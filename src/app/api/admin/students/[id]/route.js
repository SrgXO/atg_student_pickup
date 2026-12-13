import { NextResponse } from 'next/server';

export async function PATCH() {
  return NextResponse.json(
    { success: false, message: 'School student IDs are read-only after registration.' },
    { status: 405, headers: { Allow: 'OPTIONS' } }
  );
}
