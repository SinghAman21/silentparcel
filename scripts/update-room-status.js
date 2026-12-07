require('dotenv').config();
const { PrismaClient } = require('@prisma/client');

if (!process.env.DATABASE_URL) {
  throw new Error('Missing required environment variable: DATABASE_URL');
}

const prisma = new PrismaClient();

async function deactivateExpiredRooms() {
  try {
    console.log('Starting deactivation of expired chat rooms...');
    const startTime = new Date();
    console.log('Current time:', startTime.toISOString());

    // Get all active rooms and filter by their UTC expiry time
    console.log('Fetching rooms from database and checking expiry...');
    const allRooms = await prisma.chat_rooms.findMany({
      where: { is_active: true },
      select: { room_id: true, name: true, room_type: true, created_by: true, expires_at: true, created_at: true }
    });

    // expires_at is a timestamptz stored in UTC; compare directly —
    // adding a manual IST offset delayed every deactivation by 5.5h
    const now = new Date();
    const expiredRooms = allRooms.filter(room => {
      if (!room.expires_at) return false;

      const expiryTime = new Date(room.expires_at);
      console.log(`Room ${room.room_id}: expiry: ${expiryTime.toISOString()}, now: ${now.toISOString()}`);

      return expiryTime <= now;
    });

    if (!expiredRooms || expiredRooms.length === 0) {
      console.log('No expired rooms found.');
      return;
    }

    console.log(`Found ${expiredRooms.length} expired rooms to deactivate.`);
    
    let successCount = 0;
    let errorCount = 0;

    // Process each room individually
    for (const room of expiredRooms) {
      try {
        console.log(`\nProcessing expired room: ${room.room_id} (${room.name || 'Unnamed'}) - Type: ${room.room_type || 'chat'}`);
        // Keep the adjusted time for diagnostic logging only, not expiry comparisons.
        const gmtExpiry = new Date(room.expires_at.getTime() + (5.5 * 60 * 60 * 1000));
        console.log(`Room expired at: ${room.expires_at.toISOString()} (Original), GMT adjusted: ${gmtExpiry.toISOString()}, created at: ${room.created_at?.toISOString() ?? 'unknown'}`);
        
        // Deactivate the room
        console.log(`Deactivating room ${room.room_id}...`);
        const { count } = await prisma.chat_rooms.updateMany({
          where: { room_id: room.room_id, is_active: true },
          data: { is_active: false }
        });
        if (count === 0) {
          console.log(`Room ${room.room_id} is no longer active, skipping.`);
          continue;
        }
        
        console.log(`✅ Successfully deactivated room ${room.room_id}`);
        successCount++;
        
      } catch (error) {
        console.error(`❌ Error processing room ${room.room_id}:`, error);
        errorCount++;
      }
    }
    
    const endTime = new Date();
    const duration = (endTime - startTime) / 1000;
    
    console.log(`\n📊 Deactivation Summary:`);
    console.log(`   Total rooms processed: ${expiredRooms.length}`);
    console.log(`   Successfully deactivated: ${successCount}`);
    console.log(`   Errors encountered: ${errorCount}`);
    console.log(`   Duration: ${duration.toFixed(2)} seconds`);
    console.log(`   Completed at: ${endTime.toISOString()}`);

  } catch (error) {
    console.error('❌ Deactivation script failed with error:', error);
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}

// Run deactivation if this script is executed directly
if (require.main === module) {
  (async () => {
    try {
      await deactivateExpiredRooms();
      console.log('\n🎉 Deactivation completed successfully.');
      process.exitCode = 0;
    } catch (error) {
      console.error('❌ Deactivation failed:', error);
      process.exitCode = 1;
    }
  })();
}

module.exports = { 
  deactivateExpiredRooms
};
