// Public connection settings. The publishable key is safe in the browser:
// every table is locked by row-level security, and each event is only
// readable with its own secret share key (sent as the x-event-key header).
window.PARTY_CONFIG = {
  supabaseUrl: "https://xnyrsyxxkzdyllamqjbx.supabase.co",
  supabaseKey: "sb_publishable_o3fzhEPGxQntrhwPzF1MOA_gjKad1H_"
};
