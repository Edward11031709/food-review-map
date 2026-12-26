# 美食地圖評論

註冊帳號後，可以在開源地圖（Leaflet + OpenStreetMap）上標註餐廳位置，
為餐廳的每一道品項新增評分與評論。**連鎖商家不用標位置**，直接新增商家、品項就能評論。

## 功能
- 評論開放大家自由發表：不用註冊、不用 Gmail，勾「匿名評論」直接評
- 帳號採邀請制：收到邀請碼才能註冊，註冊只用帳號名稱＋密碼，不用 Gmail；受邀註冊者可選一隻動物＋動物暱稱，具名評論會顯示「🦊 暱稱」（Supabase Auth 內部用 `帳號@invite.local` 當識別碼，不寄信）
- 地圖：OpenStreetMap 圖磚、點地圖放圖釘、地點搜尋（Nominatim）、我的位置
- 一般餐廳：必須標座標；連鎖商家：`kind='chain'`，座標可空
- 品項：名稱、價格、描述；評論：一人最多給 1（只能給 0.5 或 1）＋文字，單位跟著動物走；品項顯示各單位累積，如「累積 🐈‍⬛ 2喵・🐟 0.5啵」；可篩選只看某一種動物或某種叫聲（只看「喵」含黑貓與貓），累積跟著篩選，具名評論一人一品項一則（可更新）
- 匿名評論：勾選「🎭 匿名評論」即可，不顯示名字、資料庫也不存帳號；沒登入也能匿名評，但送出後不能修改或刪除（公開後留意垃圾評論，之後可再加審核／限流）
- 沒填 Supabase 設定時自動跑本機示範模式，資料只存在瀏覽器，方便先試流程

## 連接 Supabase（免費）
1. 到 [supabase.com](https://supabase.com) 新建一個專案（不要用 Lab 專案，資料分開比較乾淨）。
   免費方案有專案數量與閒置暫停限制，建立前先確認還在免費額度內。
2. Dashboard → SQL Editor，貼上 `supabase/schema.sql` 全部內容，按 Run。
3. Dashboard → Project Settings → API，複製 **Project URL** 與 **anon public** key。
4. 填進 `config.js` 的 `supabaseUrl` / `supabaseAnonKey`。
   anon key 是前端公開用的，靠 RLS 保護；**絕對不要**放 `service_role` key。
5. Dashboard → Authentication → Providers → Email：**關閉 Confirm email**
   （帳號是站內假地址、收不到信，開著會永遠登入不了）。
   Authentication → URL Configuration 把網站網址加進 Site URL。
6. 發邀請碼：在 SQL Editor 執行
   `insert into public.invites (code, note, max_uses) values ('你的邀請碼', '給朋友', 1);`
   碼私下給受邀者，不要寫進公開 repo。沒有邀請碼的人仍可自由匿名評論，
   只是不能註冊帳號、不能新增餐廳／品項或具名評論。
   注意：不用 Gmail 的代價是忘記密碼無法自助重設，需管理員在 Dashboard 處理。

## 部署到 GitHub Pages（免費）
1. 把這個資料夾推到 GitHub repo（例如 `food-review-map`）。
2. Repo → Settings → Pages → Source 選「Deploy from a branch」，Branch 選 `main` / `(root)`。
3. 等一兩分鐘，網站會在 `https://<你的帳號>.github.io/food-review-map/`。
4. 把這個網址回填到上面 Supabase 的 URL Configuration。

## 檔案
- `index.html` / `styles.css` / `app.js`：網站本體（純靜態，無需 build）
- `config.js`：Supabase 連線設定
- `supabase/schema.sql`：資料表、RLS 權限、註冊自動建 profile
