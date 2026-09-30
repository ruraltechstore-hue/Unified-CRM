import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  'https://ogklfygeytmuoqyowmmx.supabase.co',
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9na2xmeWdleXRtdW9xeW93bW14Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk5Nzg2NjQsImV4cCI6MjEwNTU1NDY2NH0.1OqPbjuZoibIBp32uxmS-aW9zl5Nzr1f58zZLZzj9bc'
);

async function run() {
  const { data, error } = await supabase.from('profiles').select('*').order('created_at', { ascending: false }).limit(5);
  console.log('Recent Profiles:', JSON.stringify(data, null, 2));
}

run();
