# PostgreSQL Chat Setup

Chat and collaborative editing use server-side Prisma queries and periodic API polling; browser Supabase credentials and Supabase Realtime are not needed.

## Prerequisites

1. A Supabase project (create one at https://supabase.com)
2. Node.js and npm/pnpm installed
3. Your existing file sharing application

## Setup Steps

### 1. Environment Variables

Add the following environment variables to your `.env.local` file:

```env
DATABASE_URL=your_pooled_postgres_url
DIRECT_URL=your_direct_postgres_url
```

Find the PostgreSQL connection strings in your Supabase Database settings. Keep them server-side; the browser needs no Supabase key.

### 2. Database Schema

The application expects existing chat tables in the `silentparcel` schema. Do **not** blindly run the legacy `scripts/supabase-chat-schema.sql`: its unqualified statements may create tables in `public`. If migrating from `public`, move the tables, policies and triggers to `silentparcel` with a reviewed migration; see `README.md` for deployment requirements.

Verify that `chat_rooms`, `chat_messages`, `chat_participants`, `collaborative_code_documents`, and `user_cursors` already exist in `silentparcel`. Prisma mappings do not create or move production data.

### 3. Polling

The browser polls the chat APIs every 2 seconds. No Realtime publication or browser database grants are necessary. Collaborative code and cursor polling use the room APIs; frequent polling increases server and database load compared with Realtime.

### 4. Install Dependencies

Install the dependencies from `package.json` with `pnpm install`; `@prisma/client` handles server-side PostgreSQL access.

### 5. File Structure

The chat APIs live under `app/api/chat/`; `hooks/use-supabase-chat.ts` retains its name for compatibility but now polls the server. The collaborative editor lives in `components/rooms/collaborative-code-interface.tsx`.

## Features

### Polled Chat
- Messages and participant status refresh approximately every 2 seconds
- Connection status reflects successful API polling
- Failed polling requests are retried on the next interval

### Room Management
- Secure room creation with auto-generated passwords
- Room expiry with automatic cleanup
- Password-protected access
- Separate create room route for cleaner code

### User Experience
- Anonymous usernames with auto-generation
- Periodically refreshed participant list
- Online/offline status
- Message timestamps
- Auto-scroll to latest messages

## API Endpoints

### Rooms
- `POST /api/chat/rooms` - Create a new room
- `GET /api/chat/rooms?roomId=X&password=Y` - Verify room access

### Messages
- `POST /api/chat/messages` - Send a message
- `GET /api/chat/messages?roomId=X` - Get room messages

### Participants
- `POST /api/chat/participants` - Join room
- `GET /api/chat/participants?roomId=X` - Get room participants
- `PUT /api/chat/participants` - Update participant status

## Cleanup Script

The cleanup script automatically removes expired rooms and their data:

```bash
node scripts/cleanup-expired-chat-rooms.js
```

You can set up a cron job to run this periodically:

```bash
# Run every hour
0 * * * * cd /path/to/your/app && node scripts/cleanup-expired-chat-rooms.js
```

## Usage

1. **Create a Room**: Navigate to `/rooms` and click "Create Secret Room"
2. **Join a Room**: Use the room link or enter the room ID and password
3. **Chat**: Messages become visible on the next successful poll
4. **Leave**: Click "Leave Room" to exit

## Security Features

- Server-side database access; review database permissions and endpoint authorization independently
- Password-protected rooms
- Anonymous usernames
- Automatic room expiry
- No message persistence after room expiry

## Troubleshooting

### Connection Issues
- Verify `DATABASE_URL` is set on the server and the database is reachable
- Check server logs and browser network responses for errors

### Database Issues
- Ensure the schema is properly applied
- Check database-role privileges and applicable RLS policies
- Verify table permissions

### Polling Not Working
- Confirm the `/api/chat/` endpoints respond and the room has not expired
- Check network connectivity and server logs

## Migration from Old System

The server APIs now back chat and collaborative editing; Supabase Realtime and browser Supabase API keys are no longer used.

## Performance Considerations

- Messages are limited to 100 per room by default
- Rooms auto-expire to prevent data accumulation
- Polling stops on unmount; frequent polling increases server and database load
- Concurrent code edits can conflict; the editor keeps local unsaved text and asks for manual resolution

## Future Enhancements

- File sharing in chat
- Typing indicators
- Message reactions
- Room moderation tools
- Message encryption
- Custom room themes 