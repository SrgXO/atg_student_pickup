
import pool from "../../../lib/db";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  if (process.env.VERCEL_ENV !== "preview") {
    return new NextResponse(null, { status: 404 });
  }

  try {
    const [rows] = await pool.query(
      "SELECT @@server_uuid AS server_uuid"
    );

    const isDevelopment =
      rows[0].server_uuid ===
      "6c651b5c-ec27-11f1-af47-a2aa51e7217b";

    return NextResponse.json({
      connected: true,
      development_database: isDevelopment,
      verified: isDevelopment,
    }, {
      status: isDevelopment ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    });

  } catch {
    return NextResponse.json({
      connected: false,
      verified: false,
    }, { status: 503 });
  }
}
