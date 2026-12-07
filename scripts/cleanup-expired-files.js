// scripts/cleanup-expired-files.js
require('dotenv').config();
console.log('Loaded environment variables.');
const { PrismaClient } = require('@prisma/client');
const fetch = (...args) => import('node-fetch').then(mod => mod.default(...args));

const databaseUrl = process.env.DATABASE_URL;
const appwrite_project_id = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID;
const appwrite_endpoint = process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT;
const appwrite_api_key = process.env.APPWRITE_API_KEY;
const appwrite_bucket = process.env.NEXT_PUBLIC_APPWRITE_BUCKET_KEY;


if (!databaseUrl) {
  throw new Error('Missing required environment variable: DATABASE_URL');
}

const prisma = new PrismaClient();

async function cleanup() {
  console.log('Fetching all file metadata from database...');
  const files = await prisma.zip_file_metadata.findMany({
    select: { id: true, expiry_date: true, appwrite_id: true, uploaded_by: true, original_name: true }
  });

  const now = new Date();
  console.log('Current time:', now.toISOString());

  for (const file of files) {
    if (!file.expiry_date) {
      console.log(`File ${file.id} has no expiry_date, skipping.`);
      continue;
    }
    const expiryDate = new Date(file.expiry_date);
    if (expiryDate > now) {
      // Not expired, skip
      console.log(`File ${file.id} not expired (expires at ${expiryDate.toISOString()}), skipping.`);
      continue;
    }
    
    try {
      console.log(`Attempting to delete expired file ${file.id} from Appwrite...`);
      
      // Step 1: Delete from Appwrite storage first
      const appwriteResponse = await fetch(
        `${appwrite_endpoint}/storage/buckets/${appwrite_bucket}/files/${file.appwrite_id}`,
        {
          method: 'DELETE',
          headers: {
            'X-Appwrite-Project': appwrite_project_id,
            'X-Appwrite-Key': appwrite_api_key,
          },
        }
      );

      if (!appwriteResponse.ok && appwriteResponse.status !== 404) {
        // 404 means the storage object is already gone — still clean up the
        // metadata, otherwise the row is retried and skipped forever
        const errorText = await appwriteResponse.text();
        console.error(`Failed to delete file ${file.id} from Appwrite. Status: ${appwriteResponse.status}, Error: ${errorText}`);
        continue; // Skip to next file, don't delete metadata
      }

      console.log(`Successfully deleted file ${file.id} from Appwrite.`);
      
      // Step 2: Only if Appwrite deletion succeeded, delete from database
      console.log(`Deleting file ${file.id} metadata from database...`);
      const { count } = await prisma.zip_file_metadata.deleteMany({ where: { id: file.id } });
      if (count === 0) {
        console.error(`File ${file.id} metadata no longer exists; skipping audit log.`);
        continue;
      }
      
      console.log(`Successfully deleted file ${file.id} metadata from database.`);
      
      // Step 3: Only if both deletions succeeded, insert audit log
      console.log(`Inserting audit log for file ${file.id}...`);
      try {
        await prisma.audit_logs.create({ data: {
          action: 'file_deleted',
          resource_type: 'zip',
          resource_id: String(file.id),
          user_id: file.uploaded_by || null,
          metadata: {
            filename: file.original_name,
            reason: 'time limit expired',
          },
        } });
        console.log(`Successfully inserted audit log for file ${file.id}.`);
      } catch (auditError) {
        console.error(`Failed to insert audit log for file ${file.id}:`, auditError);
      }
      
    } catch (err) {
      console.error(`Error processing file ${file.id}:`, err);
    }
  }
  console.log('Cleanup script finished.');
}

async function run() {
  try {
    await cleanup();
  } finally {
    await prisma.$disconnect();
  }
}

run().catch(err => {
  console.error('Cleanup script failed:', err);
  process.exitCode = 1;
});
