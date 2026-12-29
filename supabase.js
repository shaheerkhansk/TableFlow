

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = 'https://uoqfmzoxkjupztowbzut.supabase.co';

const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_SU_F7hwz7kjN-TxuM50ZfQ_u6SQTzxl';

export const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY
);
