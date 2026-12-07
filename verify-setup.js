// Simple verification script for environment setup
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();
console.log('🔍 Verifying environment setup...\n');

// Check required environment variables
const requiredEnvVars = [

  'DATABASE_URL'
];

const optionalEnvVars = [
  'DIRECT_URL',
  'HCAPTCHA_SECRET_KEY',
  'NEXT_PUBLIC_BASE_URL'
];


console.log('Required Environment Variables:');
requiredEnvVars.forEach(varName => {
  const value = process.env[varName];
  if (value) {
    console.log(`✅ ${varName}: Set`);
  } else {
    console.log(`❌ ${varName}: Not set or using default value`);
  }
});

console.log('\nOptional Environment Variables:');
optionalEnvVars.forEach(varName => {
  const value = process.env[varName];
  if (value) {
    console.log(`✅ ${varName}: Set`);
  } else {
    console.log(`⚠️  ${varName}: Not set (optional)`);
  }
});

console.log('\n📋 Summary:');
console.log('- Make sure you have set up your Supabase project');
console.log('- Ensure the existing tables and permissions are configured in the silentparcel schema');
console.log('- Set the required environment variables in your .env.local file');
console.log('- The room creation system should work once these are properly configured');

console.log('\n🚀 Next steps:');
console.log('1. Set DATABASE_URL for server-side Prisma access');
console.log('2. Set DIRECT_URL if you plan to run Prisma schema-management commands');
console.log('3. Test the room creation flow in your application'); 