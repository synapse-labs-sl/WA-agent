import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL!;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_KEY!;

// Service client for backend operations (bypasses RLS)
export const supabase = createClient(supabaseUrl, supabaseServiceKey);
