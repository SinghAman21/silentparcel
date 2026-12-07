import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';
const CURSOR_STALE_MS = 15_000;

async function roomAvailable(roomId: string) {
  const room = await prisma.chat_rooms.findUnique({ where: { room_id: roomId } });
  return room?.is_active && room.room_type !== 'chat' &&
    (!room.expires_at || room.expires_at > new Date());
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!await roomAvailable(id)) {
      return NextResponse.json({ error: 'Room unavailable' }, { status: 404 });
    }
    const cursors = await prisma.user_cursors.findMany({
      where: {
        room_id: id,
        is_active: true,
        last_updated: { gte: new Date(Date.now() - CURSOR_STALE_MS) },
      },
      select: { user_id: true, username: true, cursor_data: true },
    });
    return NextResponse.json({ success: true, cursors }, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error('Failed to fetch cursors:', error);
    return NextResponse.json({ error: 'Failed to fetch cursors' }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { userId, username, lineNumber, column } = await request.json();
    if (typeof userId !== 'string' || !userId || userId.length > 255 ||
        typeof username !== 'string' || !username || username.length > 50 ||
        !Number.isSafeInteger(lineNumber) || lineNumber < 1 || lineNumber > 1_000_000 ||
        !Number.isSafeInteger(column) || column < 1 || column > 1_000_000) {
      return NextResponse.json({ error: 'Invalid cursor' }, { status: 400 });
    }
    if (!await roomAvailable(id)) {
      return NextResponse.json({ error: 'Room unavailable' }, { status: 404 });
    }
    const data = {
      username,

      cursor_data: { lineNumber, column },
      last_updated: new Date(),
      is_active: true,
    };
    const existing = await prisma.user_cursors.findFirst({
      where: { room_id: id, user_id: userId }, select: { id: true },
    });
    if (existing) {
      await prisma.user_cursors.update({ where: { id: existing.id }, data });
    } else {
      await prisma.user_cursors.create({ data: { room_id: id, user_id: userId, ...data } });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Failed to update cursor:', error);
    return NextResponse.json({ error: 'Failed to update cursor' }, { status: 500 });
  }
}
