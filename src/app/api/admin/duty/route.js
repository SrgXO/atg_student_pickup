import { NextResponse } from 'next/server';
import db from '@/lib/db';
import { requireUser } from '@/lib/auth';
export const dynamic = 'force-dynamic';
const reply = (message,status=400) => NextResponse.json({success:false,message},{status});
export async function GET(request) {
 try {
  const a=await requireUser('ADMIN'); if(!a.user)return reply(a.error,a.status);
  const date=new URL(request.url).searchParams.get('date') || (await db.query("SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS today"))[0][0].today;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return reply('Invalid date');
  const end=new URL(request.url).searchParams.get("end") || date;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(end)||end<date||(Date.parse(end)-Date.parse(date))/86400000>42)return reply("Invalid date range");
  const [assignments]=await db.query(`SELECT d.duty_id,d.teacher_id,d.slot_id,d.session_id,DATE_FORMAT(d.duty_date,'%Y-%m-%d') duty_date,g.gate_code,gs.slot_number gate_slot,s.session_code,s.session_name,TIME_FORMAT(d.start_time,'%H:%i') start_time,TIME_FORMAT(d.end_time,'%H:%i') end_time,CONCAT(u.first_name,' ',u.last_name) teacher_name FROM duty_schedule d JOIN gate_slots gs ON gs.slot_id=d.slot_id JOIN gates g ON g.gate_id=gs.gate_id JOIN duty_sessions s ON s.session_id=d.session_id JOIN teachers t ON t.teacher_id=d.teacher_id JOIN users u ON u.user_id=t.user_id WHERE d.duty_date BETWEEN ? AND ? ORDER BY s.default_start_time,g.gate_code,gs.slot_number`,[date,end]);
  const [teachers]=await db.query(`SELECT t.teacher_id,CONCAT(u.first_name,' ',u.last_name) teacher_name FROM teachers t JOIN users u ON u.user_id=t.user_id WHERE u.is_active=1`);
  return NextResponse.json({success:true,date,assignments,teachers});
 }catch(e){console.error(e);return reply('Failed to load duties',500)}
}
export async function POST(request){
 let c;try{
 const a=await requireUser('ADMIN');if(!a.user)return reply(a.error,a.status);
 const b=await request.json();const ids=[b.teacher_id,b.slot_id,b.session_id].map(Number);
 if(ids.some(x=>!Number.isSafeInteger(x)||x<1)||!/^\d{4}-\d{2}-\d{2}$/.test(b.duty_date))return reply('Invalid assignment');
 c=await db.getConnection();await c.beginTransaction();
 const [rows]=await c.query(`SELECT s.default_start_time,s.default_end_time FROM gate_slots gs JOIN gates g ON g.gate_id=gs.gate_id JOIN duty_sessions s ON s.session_id=? JOIN teachers t ON t.teacher_id=? JOIN users u ON u.user_id=t.user_id WHERE gs.slot_id=? AND gs.is_active=1 AND g.is_active=1 AND s.is_active=1 AND u.is_active=1 FOR UPDATE`,[ids[2],ids[0],ids[1]]);
 if(!rows.length){await c.rollback();return reply('Inactive or missing configuration');}
 const r=rows[0];
 const [legacy]=await c.query("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='duty_schedule' AND COLUMN_NAME IN ('gate_slot','gate_code')");
 const names=legacy.map(x=>x.COLUMN_NAME); const extra=names.length?','+names.join(','):''; const marks=names.map(()=>',?').join('');
 const [result]=await c.query(`INSERT INTO duty_schedule (teacher_id,slot_id,session_id,duty_date,start_time,end_time,created_by${extra}) VALUES (?,?,?,?,?,?,?${marks})`,[...ids,b.duty_date,r.default_start_time,r.default_end_time,a.user.user_id,...names.map(()=> 'A')]);
 await c.commit();return NextResponse.json({success:true,duty_id:result.insertId},{status:201});
 }catch(e){if(c)await c.rollback();console.error(e);return reply(e.code==='ER_DUP_ENTRY'?'Teacher or slot already assigned in this session':'Failed to create assignment',e.code==='ER_DUP_ENTRY'?409:500)}finally{c?.release()}
}
