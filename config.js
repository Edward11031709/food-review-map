// 填入你 Supabase 專案的 Project URL 與 anon public key 後，網站就會切換成正式模式。
// anon key 本來就是給前端公開使用的，靠資料庫 RLS 保護資料；
// 絕對不要把 service_role key 放進來。
// 留空時網站以本機示範模式運作（資料只存在這台裝置的瀏覽器）。
window.APP_CONFIG = {
  supabaseUrl: "",
  supabaseAnonKey: ""
};
