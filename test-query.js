
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(supabaseUrl, supabaseKey);

async function check() {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, email, role, is_active, phone, avatar_url, last_seen_at, created_at, branch_id, branches(name)')
    .order('created_at', { ascending: false });

  console.log('Error:', error);
  console.log('Data:', data?.length);
}

check();
