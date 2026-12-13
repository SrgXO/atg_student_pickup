import { NextResponse } from "next/server";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function DELETE(request,ctx){return change(request,ctx,true)}
export async function PATCH(request,ctx){return change(request,ctx,false)}
async function change(request,{params},deleting){
 let c;const fail=(message,status=400)=>NextResponse.json({success:false,message},{status});
 try{const auth=await requireUser('ADMIN');if(!auth.user)return fail(auth.error,auth.status);
 const id=Number((await params).id),b=await request.json(),ids=[b.teacher_id,b.slot_id,b.session_id].map(Number);
 if(!Number.isSafeInteger(id)||id<1||(!deleting&&ids.some(n=>!Number.isSafeInteger(n)||n<1))||!['single','future','all'].includes(b.scope))return fail('Invalid edit');
 c=await db.getConnection();await c.beginTransaction();
 const [original]=await c.query('SELECT *, DATE_FORMAT(duty_date,"%Y-%m-%d") AS date_key FROM duty_schedule WHERE duty_id=? FOR UPDATE',[id]);
 if(!original.length){await c.rollback();return fail('Assignment not found',404)}
 const o=original[0];
 const [targets]=await c.query(o.series_id&&b.scope!=='single'?'SELECT duty_id FROM duty_schedule WHERE series_id=? AND duty_date>=? FOR UPDATE':'SELECT duty_id FROM duty_schedule WHERE duty_id=? FOR UPDATE',o.series_id&&b.scope!=='single'?[o.series_id,b.scope==='all'?new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bangkok',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()):o.date_key]:[id]);
 if(!targets.length){await c.rollback();return fail("No editable events",409)}
 const keys=targets.map(t=>t.duty_id).sort((a,b)=>a-b);
 const [blocked]=await c.query('SELECT duty_id FROM duty_schedule WHERE duty_id IN (?) AND duty_date<CURDATE() LIMIT 1',[keys]);
 const [history]=await c.query('SELECT pickup_queue_id FROM pickup_queue WHERE handled_by_duty_id IN (?) LIMIT 1',[keys]);
 if(blocked.length||history.length){await c.rollback();return fail('Past assignments or assignments with pickup history cannot be edited',409)}
 if(!deleting){
 var [valid]=await c.query('SELECT s.default_start_time,s.default_end_time FROM gate_slots gs JOIN gates g ON g.gate_id=gs.gate_id JOIN duty_sessions s ON s.session_id=? JOIN teachers t ON t.teacher_id=? JOIN users u ON u.user_id=t.user_id WHERE gs.slot_id=? AND gs.is_active=1 AND g.is_active=1 AND s.is_active=1 AND u.is_active=1 FOR UPDATE',[ids[2],ids[0],ids[1]]);
 if(!valid.length){await c.rollback();return fail('Inactive or missing configuration')}
 }
 if(b.preview===true){await c.rollback();return NextResponse.json({success:true,count:keys.length,ids:keys})}
 if(JSON.stringify(b.expected_ids)!==JSON.stringify(keys)){await c.rollback();return fail('Assignments changed. Review the edit again.',409)}
 if(deleting)await c.query('DELETE FROM duty_schedule WHERE duty_id IN (?)',[keys]);else await c.query('UPDATE duty_schedule SET teacher_id=?,slot_id=?,session_id=?,start_time=?,end_time=?,updated_by=? WHERE duty_id IN (?)',[...ids,valid[0].default_start_time,valid[0].default_end_time,auth.user.user_id,keys]);
 await c.commit();return NextResponse.json({success:true,count:keys.length});
 }catch(e){if(c)await c.rollback();console.error(e);return fail(e.code==='ER_DUP_ENTRY'?'Teacher or slot conflict. No assignments changed.':'Failed to edit assignments',e.code==='ER_DUP_ENTRY'?409:500)}finally{c?.release()}
}
