
import { NextResponse } from "next/server";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function DELETE(request, { params }) {
  let connection;

  try {
    const auth = await requireUser("ADMIN");

if (!auth.user) {
  return NextResponse.json(
    {
      success: false,
      message: auth.error,
    },
    { status: auth.status }
  );
}
    const { id } = await params;
    const dutyId = Number(id);

    if (!Number.isSafeInteger(dutyId) || dutyId <= 0) {
      return NextResponse.json(
        { success: false, message: "Invalid duty ID." },
        { status: 400 }
      );
    }

    connection = await db.getConnection();
    await connection.beginTransaction();


    // Lock the selected duty assignment.
    const [duties] = await connection.query(
      `
      SELECT
        duty_id,
        teacher_id,
        duty_date,
        slot_id AS gate_slot
      FROM duty_schedule
      WHERE duty_id = ?
      FOR UPDATE
      `,
      [dutyId]
    );

    if (duties.length === 0) {
      await connection.rollback();

      return NextResponse.json(
        {
          success: false,
          message: "Duty assignment not found.",
        },
        { status: 404 }
      );
    }

    const duty = duties[0];

    // Do not remove an assignment if the teacher is
    // already handling active pickups on that date.
    const [activePickups] = await connection.query(
      `
      SELECT pq.pickup_queue_id
      FROM pickup_queue pq
      WHERE pq.handled_by_duty_id = ?
      LIMIT 1
      `,
      [
        dutyId,
      ]
    );

    if (activePickups.length > 0) {
      await connection.rollback();

      return NextResponse.json(
        {
          success: false,
          message:
            "Cannot delete this assignment because it has pickup history.",
        },
        { status: 409 }
      );
    }

    await connection.query(
      `
      DELETE FROM duty_schedule
      WHERE duty_id = ?
      `,
      [dutyId]
    );

    await connection.commit();

    return NextResponse.json({
      success: true,
      message: `Gate ${duty.gate_slot} assignment deleted.`,
    });
  } catch (error) {
    if (connection) {
      await connection.rollback();
    }

    console.error("DELETE DUTY ERROR:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Failed to delete duty assignment.",
      },
      { status: 500 }
    );
  } finally {
    if (connection) connection.release();
  }
}

// Future scope means existing assignments with the same original teacher, slot and session.
export async function PATCH(request,{params}){
 let c;const fail=(message,status=400)=>NextResponse.json({success:false,message},{status});
 try{const auth=await requireUser('ADMIN');if(!auth.user)return fail(auth.error,auth.status);
 const id=Number((await params).id),b=await request.json(),ids=[b.teacher_id,b.slot_id,b.session_id].map(Number);
 if(!Number.isSafeInteger(id)||id<1||ids.some(n=>!Number.isSafeInteger(n)||n<1)||!['single','future'].includes(b.scope))return fail('Invalid edit');
 c=await db.getConnection();await c.beginTransaction();
 const [original]=await c.query('SELECT *, DATE_FORMAT(duty_date,"%Y-%m-%d") AS date_key FROM duty_schedule WHERE duty_id=? FOR UPDATE',[id]);
 if(!original.length){await c.rollback();return fail('Assignment not found',404)}
 const o=original[0];
 const [targets]=await c.query(b.scope==='future'?'SELECT duty_id FROM duty_schedule WHERE teacher_id=? AND slot_id=? AND session_id=? AND duty_date>=? FOR UPDATE':'SELECT duty_id FROM duty_schedule WHERE duty_id=? FOR UPDATE',b.scope==='future'?[o.teacher_id,o.slot_id,o.session_id,o.date_key]:[id]);
 const keys=targets.map(t=>t.duty_id).sort((a,b)=>a-b);
 const [blocked]=await c.query('SELECT duty_id FROM duty_schedule WHERE duty_id IN (?) AND duty_date<CURDATE() LIMIT 1',[keys]);
 const [history]=await c.query('SELECT pickup_queue_id FROM pickup_queue WHERE handled_by_duty_id IN (?) LIMIT 1',[keys]);
 if(blocked.length||history.length){await c.rollback();return fail('Past assignments or assignments with pickup history cannot be edited',409)}
 const [valid]=await c.query('SELECT s.default_start_time,s.default_end_time FROM gate_slots gs JOIN gates g ON g.gate_id=gs.gate_id JOIN duty_sessions s ON s.session_id=? JOIN teachers t ON t.teacher_id=? JOIN users u ON u.user_id=t.user_id WHERE gs.slot_id=? AND gs.is_active=1 AND g.is_active=1 AND s.is_active=1 AND u.is_active=1 FOR UPDATE',[ids[2],ids[0],ids[1]]);
 if(!valid.length){await c.rollback();return fail('Inactive or missing configuration')}
 if(b.preview===true){await c.rollback();return NextResponse.json({success:true,count:keys.length,ids:keys})}
 if(JSON.stringify(b.expected_ids)!==JSON.stringify(keys)){await c.rollback();return fail('Assignments changed. Review the edit again.',409)}
 await c.query('UPDATE duty_schedule SET teacher_id=?,slot_id=?,session_id=?,start_time=?,end_time=? WHERE duty_id IN (?)',[...ids,valid[0].default_start_time,valid[0].default_end_time,keys]);
 await c.commit();return NextResponse.json({success:true,count:keys.length});
 }catch(e){if(c)await c.rollback();console.error(e);return fail(e.code==='ER_DUP_ENTRY'?'Teacher or slot conflict. No assignments changed.':'Failed to edit assignments',e.code==='ER_DUP_ENTRY'?409:500)}finally{c?.release()}
}
