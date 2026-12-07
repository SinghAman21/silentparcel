// scripts/cleanup-expired-rooms.js
// This script deletes chat rooms where is_active is FALSE and creates audit logs.
require('dotenv').config();
const { PrismaClient } = require('@prisma/client');

if (!process.env.DATABASE_URL) {
  throw new Error('Missing required environment variable: DATABASE_URL');
}

const prisma = new PrismaClient();

async function deleteInactiveRooms() {
  try {
    console.log('Starting deletion of inactive chat rooms...');
    const startTime = new Date();
    console.log('Current time:', startTime.toISOString());

    // Get all rooms where is_active is FALSE
    console.log('Fetching inactive rooms from database...');
    const inactiveRooms = await prisma.chat_rooms.findMany({
      where: { is_active: false },
      select: { room_id: true, name: true, room_type: true, created_by: true, expires_at: true, created_at: true }
    });

    if (!inactiveRooms || inactiveRooms.length === 0) {
      console.log('No inactive rooms found to delete.');
      return;
    }

    console.log(`Found ${inactiveRooms.length} inactive rooms to delete.`);
    
    let successCount = 0;
    let errorCount = 0;

    // Process each inactive room individually
    for (const room of inactiveRooms) {
      try {
        console.log(`\nDeleting inactive room: ${room.room_id} (${room.name || 'Unnamed'}) - Type: ${room.room_type || 'chat'}`);
        
        // Delete the inactive room record
        console.log(`Deleting room record ${room.room_id}...`);
        const { count } = await prisma.chat_rooms.deleteMany({
          where: { room_id: room.room_id, is_active: false } // Extra safety check
        });
        if (count === 0) {
          console.log(`Room ${room.room_id} is no longer inactive; skipping audit log.`);
          continue;
        }
        
        // Insert audit log for room deletion
        console.log(`Inserting audit log for deleted room ${room.room_id}...`);
        try {
          await prisma.audit_logs.create({ data: {
            action: 'room_record_deleted',
            resource_type: 'chat_room',
            resource_id: room.room_id,
            user_id: room.created_by || null,
            metadata: {
              room_name: room.name,
              room_type: room.room_type,
              expired_at: room.expires_at?.toISOString() ?? null,
              created_at: room.created_at?.toISOString() ?? null,
              reason: 'inactive room record deleted',
              deletion_time: new Date().toISOString()
            }
          } });
        } catch (auditError) {
          console.error(`Failed to insert audit log for deleted room ${room.room_id}:`, auditError);
        }
        
        console.log(`✅ Successfully deleted inactive room ${room.room_id}`);
        successCount++;
        
      } catch (error) {
        console.error(`❌ Error processing inactive room ${room.room_id}:`, error);
        errorCount++;
      }
    }
    
    const endTime = new Date();
    const duration = (endTime - startTime) / 1000;
    
    console.log(`\n📊 Deletion Summary:`);
    console.log(`   Total inactive rooms processed: ${inactiveRooms.length}`);
    console.log(`   Successfully deleted: ${successCount}`);
    console.log(`   Errors encountered: ${errorCount}`);
    console.log(`   Duration: ${duration.toFixed(2)} seconds`);
    console.log(`   Completed at: ${endTime.toISOString()}`);

  } catch (error) {
    console.error('❌ Cleanup script failed with error:', error);
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}

// Run cleanup if this script is executed directly
if (require.main === module) {
  (async () => {
    try {
      await deleteInactiveRooms();
      console.log('\n🎉 Cleanup completed successfully.');
      process.exitCode = 0;
    } catch (error) {
      console.error('❌ Cleanup failed:', error);
      process.exitCode = 1;
    }
  })();
}

module.exports = { 
  deleteInactiveRooms
}; 