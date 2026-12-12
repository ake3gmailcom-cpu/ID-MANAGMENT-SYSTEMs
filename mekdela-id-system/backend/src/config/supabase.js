import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;
const storageBucket = process.env.SUPABASE_STORAGE_BUCKET || "student_photos";

if (!supabaseUrl || !supabaseSecretKey) {
  throw new Error("Missing Supabase Storage configuration.");
}

export const supabase = createClient(supabaseUrl, supabaseSecretKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
});

export const photoBucket = storageBucket;
