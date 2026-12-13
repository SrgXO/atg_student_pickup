import { NextResponse } from 'next/server';
import { recurrenceDates } from '@/lib/dutyRecurrence';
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
  const [assignments]=await db.query(`SELECT d.duty_id,d.series_id,d.teacher_id,d.slot_id,d.session_id,DATE_FORMAT(d.duty_date,'%Y-%m-%d') duty_date,g.gate_code,gs.slot_number gate_slot,s.session_code,s.session_name,TIME_FORMAT(d.start_time,'%H:%i') start_time,TIME_FORMAT(d.end_time,'%H:%i') end_time,CONCAT(u.first_name,' ',u.last_name) teacher_name FROM duty_schedule d JOIN gate_slots gs ON gs.slot_id=d.slot_id JOIN gates g ON g.gate_id=gs.gate_id JOIN duty_sessions s ON s.session_id=d.session_id JOIN teachers t ON t.teacher_id=d.teacher_id JOIN users u ON u.user_id=t.user_id WHERE d.duty_date BETWEEN ? AND ? ORDER BY s.default_start_time,g.gate_code,gs.slot_number`,[date,end]);
  const [teachers]=await db.query(`SELECT t.teacher_id,CONCAT(u.first_name,' ',u.last_name) teacher_name FROM teachers t JOIN users u ON u.user_id=t.user_id WHERE u.is_active=1`);
  return NextResponse.json({success:true,date,assignments,teachers});
 }catch(e){console.error(e);return reply('Failed to load duties',500)}
}
export async function POST(request){
 let c;try{
 const a=await requireUser('ADMIN');if(!a.user)return reply(a.error,a.status);
 const b=await request.json();const ids=[b.teacher_id,b.slot_id,b.session_id].map(Number);
 if(ids.some(x=>!Number.isSafeInteger(x)||x<1)||!/^\d{4}-\d{2}-\d{2}$/.test(b.duty_date))return reply('Invalid assignment');
 let rec;try{rec=recurrenceDates(b)}catch(e){return reply(e.message)}
 c=await db.getConnection();await c.beginTransaction();
 const [clock]=await c.query("SELECT DATE_FORMAT(CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+07:00'),'%Y-%m-%d') today");
 if(rec.dates[0]<clock[0].today){await c.rollback();return reply('Cannot schedule past dates');}
 const [rows]=await c.query(`SELECT s.default_start_time,s.default_end_time FROM gate_slots gs JOIN gates g ON g.gate_id=gs.gate_id JOIN duty_sessions s ON s.session_id=? JOIN teachers t ON t.teacher_id=? JOIN users u ON u.user_id=t.user_id WHERE gs.slot_id=? AND gs.is_active=1 AND g.is_active=1 AND s.is_active=1 AND u.is_active=1 FOR UPDATE`,[ids[2],ids[0],ids[1]]);
 if(!rows.length){await c.rollback();return reply('Inactive or missing configuration');}
 const r=rows[0];
 const [legacy]=await c.query("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='duty_schedule' AND COLUMN_NAME IN ('gate_slot','gate_code')");
 const names=legacy.map(x=>x.COLUMN_NAME); const extra=names.length?','+names.join(','):''; const marks=names.map(()=>',?').join('');
 const [conflicts]=await c.query("SELECT DATE_FORMAT(duty_date,'%Y-%m-%d') duty_date,teacher_id,slot_id FROM duty_schedule WHERE duty_date IN (?) AND session_id=? AND (teacher_id=? OR slot_id=?) FOR UPDATE",[rec.dates,ids[2],ids[0],ids[1]]);
 if(conflicts.length){await c.rollback();return reply('Conflicts on '+[...new Set(conflicts.map(x=>x.duty_date))].join(', ')+'. No assignments created.',409)}
 if(b.preview){await c.rollback();return NextResponse.json({success:true,count:rec.dates.length,dates:rec.dates})}
 let series=null;if(rec.type!=='NONE'){const [r]=await c.query('INSERT INTO duty_series (recurrence_type,recurrence_days,start_date,end_date,created_by) VALUES (?,?,?,?,?)',[rec.type,JSON.stringify(rec.selected),b.duty_date,rec.end,a.user.user_id]);series=r.insertId}
 for(const day of rec.dates)await c.query(`INSERT INTO duty_schedule (series_id,teacher_id,slot_id,session_id,duty_date,start_time,end_time,created_by${extra}) VALUES (?,?,?,?,?,?,?,?${marks})`,[series,...ids,day,r.default_start_time,r.default_end_time,a.user.user_id,...names.map(()=> 'A')]);
 await c.commit();return NextResponse.json({success:true,count:rec.dates.length,series_id:series},{status:201});
 }catch(e){if(c)await c.rollback();console.error(e);return reply(e.code==='ER_DUP_ENTRY'?'Teacher or slot already assigned in this session':'Failed to create assignment',e.code==='ER_DUP_ENTRY'?409:500)}finally{c?.release()}
}
