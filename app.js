const cfg = window.APP_CONFIG || {};
const live = Boolean(cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase);
const sb = live ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey) : null;

const inviteToken = new URLSearchParams(location.search).get("invite") || "";
const inviteAnimal = new URLSearchParams(location.search).get("animal") || "";
const state = { user: null, restaurants: [], items: [], reviews: [], likes: [], selectedId: null, selectedItemId: null, pendingPin: null, pendingAddress: "", animalFilter: "", unitFilter: "" };
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const uid = () => crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random();
const ANIMAL_UNITS={"🐈‍⬛":"喵","🐱":"喵","🐟":"啵","🐙":"啵","🐶":"汪","🦊":"嚶","🐼":"咩","🐰":"噗","🦉":"咕","🐢":"咚","🦁":"嗷","🐷":"哼","🐸":"呱","🦄":"虹","🐤":"啾","🐺":"嗚","🦆":"嘎","🐾":"分"};
const ANIMAL_NAMES={"🐈‍⬛":"黑貓","🐟":"魚","🦊":"狐狸","🐱":"貓","🐶":"狗","🐼":"熊貓","🐰":"兔子","🦉":"貓頭鷹","🐢":"烏龜","🦁":"獅子","🐷":"小豬","🐸":"青蛙","🦄":"獨角獸","🐙":"章魚","🐤":"小雞","🐺":"狼","🦆":"鴨子"};
// 種類：黑貓屬於貓，篩選「貓」會包含黑貓與貓
const ANIMAL_SPECIES={"🐈‍⬛":"貓","🐱":"貓","🦁":"貓","🐶":"犬","🐺":"犬","🦊":"犬","🐟":"水生","🐙":"水生","🦉":"鳥","🐤":"鳥","🦆":"鳥","🐰":"兔","🐼":"熊","🐷":"豬","🐸":"蛙","🐢":"龜","🦄":"傳說"};
const unitOf=a=>ANIMAL_UNITS[a]||"分";
const unitForReview=v=>v.rating_unit==="星"?"星":unitOf(v.animal_emoji);
const fmtRating=v=>v.rating_unit==="星"?"⭐".repeat(+v.rating):`${v.animal_emoji||"🐾"} ${(+v.rating).toString().replace(/\.0$/,"")}${unitForReview(v)}`;
function toast(msg){ const t=$("#toast"); t.textContent=msg; t.classList.add("show"); setTimeout(()=>t.classList.remove("show"),3200); }

/* ---------- 本機示範模式資料 ---------- */
const DEMO_KEY = "food-review-map-demo-v4";
function demoSeed(){
  const r1=uid(),r2=uid(),r3=uid(),i1=uid(),i2=uid(),i3=uid(),i4=uid();
  return {
    users:[], session:null, invites:[{code:"WELCOME",max_uses:99,used_count:0}],
    restaurants:[
      {id:r1,kind:"independent",name:"示範：巷口牛肉麵",category:"牛肉麵",address:"台北市中正區（示範）",lat:25.0478,lng:121.5170},
      {id:r2,kind:"independent",name:"示範：夜市鹽酥雞",category:"夜市小吃",address:"台北市士林區（示範）",lat:25.0880,lng:121.5240},
      {id:r3,kind:"chain",name:"示範連鎖：麥當勞",category:"速食",address:"",lat:null,lng:null}
    ],
    items:[
      {id:i1,restaurant_id:r1,name:"紅燒牛肉麵",price:180,description:"湯頭濃郁"},
      {id:i2,restaurant_id:r1,name:"小菜拼盤",price:60,description:""},
      {id:i3,restaurant_id:r2,name:"鹽酥雞（大份）",price:100,description:"九層塔很香"},
      {id:i4,restaurant_id:r3,name:"大麥克",price:85,description:"連鎖品項，不用標分店也能評"}
    ],
    reviews:[
      {id:uid(),menu_item_id:i1,rating:1,animal_emoji:"🐈‍⬛",rating_unit:"喵",comment:"示範評論：牛肉很嫩。",author_name:"🐈‍⬛ 示範黑貓",created_at:new Date().toISOString()},
      {id:uid(),menu_item_id:i1,rating:0.5,animal_emoji:"🐟",rating_unit:"啵",comment:"示範評論：湯頭不錯。",author_name:"🎭 匿名食客",created_at:new Date().toISOString()},
      {id:uid(),menu_item_id:i4,rating:1,animal_emoji:"🐟",rating_unit:"啵",comment:"示範評論：品質穩定。",author_name:"🐟 示範小魚",created_at:new Date().toISOString()}
    ]
  };
}
function demoLoad(){
  try{ const raw=localStorage.getItem(DEMO_KEY); if(raw) return JSON.parse(raw); }catch(e){}
  const seed=demoSeed(); localStorage.setItem(DEMO_KEY,JSON.stringify(seed)); return seed;
}
let demo = live ? null : demoLoad();
function demoSave(){ localStorage.setItem(DEMO_KEY,JSON.stringify(demo)); }
async function sha256(text){
  const buf=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,"0")).join("");
}

/* ---------- 地圖（Leaflet + OpenStreetMap，開源） ---------- */
const map = L.map("map").setView([23.7,120.9],8);
// 預設簡約地圖：OpenStreetMap 圖磚 + CSS 淡化濾鏡（免 API key），右上角可切回標準地圖
const minimalLayer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{
  maxZoom:19, className:"minimal-tiles",
  attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
});
const standardLayer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{
  maxZoom:19, attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
});
minimalLayer.addTo(map);
// 簡約圖磚載入失敗時自動切回標準地圖，避免一片空白
let tileErrors=0;
minimalLayer.on("tileerror",()=>{
  if(++tileErrors>=3 && map.hasLayer(minimalLayer)){
    map.removeLayer(minimalLayer);
    standardLayer.addTo(map);
  }
});
L.control.layers({"簡約地圖":minimalLayer,"標準地圖":standardLayer}).addTo(map);
let markers=[], pendingMarker=null;
function updatePinStatus(){
  const el=$("#pinStatus"); if(!el) return;
  el.textContent=state.pendingPin
    ?"已選位置"+(state.pendingAddress?"："+state.pendingAddress:"")
    :"未選位置";
}
function setPendingPin(latlng,address=""){
  state.pendingPin=latlng; state.pendingAddress=address;
  if(pendingMarker) pendingMarker.remove();
  pendingMarker=L.marker(latlng).addTo(map).bindPopup("新店家位置").openPopup();
  $("#addRestaurantCard").open=true;
  updatePinStatus();
}
map.on("click",e=>{ setPendingPin(e.latlng); toast("已選位置，填店家名稱"); });
$("#locateBtn").onclick=()=>{
  if(!navigator.geolocation) return toast("這台裝置不支援定位");
  navigator.geolocation.getCurrentPosition(p=>{
      const ll=L.latLng(p.coords.latitude,p.coords.longitude);
      map.setView(ll,16); setPendingPin(ll); toast("已用你的位置");
    },()=>toast("定位失敗"));
};
$("#searchBtn").onclick=async()=>{
  const q=$("#placeSearch").value.trim(); if(!q) return;
  $("#searchResults").innerHTML='<p class="muted">搜尋中…</p>';
  try{
    const url="https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=tw&q="+encodeURIComponent(q);
    const rows=await (await fetch(url)).json();
    $("#searchResults").innerHTML=rows.length?"":'<p class="muted">找不到地點</p>';
    rows.forEach(r=>{
      const b=document.createElement("button"); b.textContent=r.display_name;
      b.onclick=()=>{
        const ll=L.latLng(+r.lat,+r.lon); map.setView(ll,16);
        setPendingPin(ll,r.display_name);
        $("#searchResults").innerHTML="";
      };
      $("#searchResults").appendChild(b);
    });
  }catch(e){ $("#searchResults").innerHTML='<p class="muted">搜尋失敗，請點地圖選位置</p>'; }
};

/* ---------- 資料載入 ---------- */
async function loadData(){
  if(live){
    const [r,i,v,lk]=await Promise.all([
      sb.from("restaurants").select("*").order("created_at",{ascending:false}),
      sb.from("menu_items").select("*").order("created_at"),
      sb.from("reviews").select("*,profiles!reviews_user_id_fkey(display_name,animal_emoji)").order("created_at",{ascending:false}),
      sb.from("review_likes").select("review_id,user_id")
    ]);
    if(r.error||i.error||v.error) throw (r.error||i.error||v.error);
    state.restaurants=r.data; state.items=i.data; state.likes=lk.error?[]:lk.data;
    state.reviews=v.data.map(x=>({...x,author_name:x.is_anonymous?"🎭 匿名食客":((x.profiles?.animal_emoji||"🐾")+" "+(x.profiles?.display_name||"食客"))}));
    const {data:{session}}=await sb.auth.getSession();
    if(session){
      const {data:prof}=await sb.from("profiles").select("display_name,animal_emoji,has_animal,is_admin").eq("id",session.user.id).maybeSingle();
      const animal=prof?.animal_emoji||session.user.user_metadata?.animal_emoji||"👤";
      const hasAnimal=prof?!!prof.has_animal:!!ANIMAL_NAMES[animal];
      const display=prof?.display_name||session.user.user_metadata?.display_name||session.user.user_metadata?.username||"食客";
      state.user={id:session.user.id,username:session.user.user_metadata?.username,animal,hasAnimal,
        isAdmin:!!prof?.is_admin,name:(hasAnimal?animal+" ":"")+display};
    }else state.user=null;
  }else{
    state.restaurants=demo.restaurants; state.items=demo.items; state.reviews=demo.reviews; state.likes=demo.likes||[];
    state.user=demo.session;
  }
  render();
}
function visibleReviews(itemId){
  return state.reviews.filter(r=>r.menu_item_id===itemId
    &&(!state.animalFilter||(state.animalFilter.startsWith("sp:")?ANIMAL_SPECIES[r.animal_emoji]===state.animalFilter.slice(3):r.animal_emoji===state.animalFilter))
    &&(!state.unitFilter||unitForReview(r)===state.unitFilter));
}
function totalsFor(itemId){ return totalsText(visibleReviews(itemId)); }
function totalsForRestaurant(restaurantId){
  const ids=new Set(state.items.filter(i=>i.restaurant_id===restaurantId).map(i=>i.id));
  return totalsText(state.reviews.filter(v=>ids.has(v.menu_item_id)
    &&(!state.animalFilter||(state.animalFilter.startsWith("sp:")?ANIMAL_SPECIES[v.animal_emoji]===state.animalFilter.slice(3):v.animal_emoji===state.animalFilter))
    &&(!state.unitFilter||unitForReview(v)===state.unitFilter)));
}
function totalsText(rs){
  // 一人對一品項最多給 1（0.5 或 1），顯示各動物單位的累積，例如「累積 2喵・0.5啵」
  const by={}; let starSum=0,starN=0;
  rs.forEach(r=>{ if(r.rating_unit==="星"){ starSum+=+r.rating; starN++; return; }
    const k=(r.animal_emoji||"🐾")+"|"+unitForReview(r);
    by[k]=(by[k]||0)+(+r.rating); });
  const parts=Object.entries(by).sort((a,b)=>b[1]-a[1])
    .map(([k,v])=>{ const [animal,unit]=k.split("|");
      return `${animal} ${v.toString().replace(/\.0$/,"")}${unit}`; });
  if(starN) parts.push(`⭐ ${(starSum/starN).toFixed(1)}（${starN} 人）`);
  return {text:parts.length?"累積 "+parts.join("・"):"還沒有評分",n:rs.length};
}
function paws(n){ const full=Math.floor(n); return "🐾".repeat(full)+(n-full>=0.5?"½":""); }

/* ---------- 畫面 ---------- */
function render(){
  $("#modeBanner").className="banner"+(live?" live":"");
  $("#modeBanner").textContent=live?"":"示範模式（資料只存在這台裝置）";
  $("#authBox").innerHTML=state.user
    ?`<span>👋 ${esc(state.user.name)}</span> ${(state.user.isAdmin||state.user.hasAnimal)?`<select id="inviteAnimal" aria-label="邀請的動物">${Object.keys(ANIMAL_NAMES).map(a=>`<option value="${a}">${a} ${ANIMAL_NAMES[a]}</option>`).join("")}</select><button class="ghost" id="inviteLinkBtn">產生邀請連結</button>`:""} <button class="ghost" id="logoutBtn">登出</button>`
    :`<button id="openAuthBtn">註冊／登入</button>`;
  const open=$("#openAuthBtn"); if(open) open.onclick=()=>$("#authDialog").showModal();
  const out=$("#logoutBtn"); if(out) out.onclick=logout;
  const inv=$("#inviteLinkBtn"); if(inv) inv.onclick=makeInviteLink;

  markers.forEach(m=>m.remove()); markers=[];
  state.restaurants.filter(r=>r.lat!=null&&r.lng!=null).forEach(r=>{
    const m=L.marker([r.lat,r.lng]).addTo(map)
      .bindPopup(`<b>${esc(r.name)}</b><br>${esc(r.category||"")}<br><button onclick="selectRestaurant('${r.id}')">選品項</button>`);
    m.on("click",()=>selectRestaurant(r.id,false));
    markers.push(m);
  });

  const q=$("#filterInput").value.trim().toLowerCase();
  const list=state.restaurants.filter(r=>!q||r.name.toLowerCase().includes(q)
    ||(r.category||"").toLowerCase().includes(q)
    ||state.items.some(i=>i.restaurant_id===r.id&&i.name.toLowerCase().includes(q)));
  $("#restaurantList").innerHTML=list.length?list.map(r=>{
    const items=state.items.filter(i=>i.restaurant_id===r.id);
    const n=state.reviews.filter(v=>items.some(i=>i.id===v.menu_item_id)).length;
    const tot=totalsForRestaurant(r.id);
    return `<div class="restaurant ${r.id===state.selectedId?"active":""}" onclick="selectRestaurant('${r.id}')">
      <b>${esc(r.name)}</b><span class="tag">${r.kind==="chain"?"連鎖":esc(r.category||"餐廳")}</span>
      <div class="muted small">${items.length} 個品項・${n} 則評論${tot.n?`・店家${esc(tot.text)}`:""}</div></div>`;
  }).join(""):'<p class="muted">還沒有店家</p>';
  renderDetail();
}
window.selectRestaurant=(id,pan=true)=>{
  state.selectedId=id;
  const r=state.restaurants.find(x=>x.id===id);
  const items=state.items.filter(i=>i.restaurant_id===id);
  const q=$("#filterInput").value.trim().toLowerCase();
  const hit=q?items.find(i=>i.name.toLowerCase().includes(q)):null;
  state.selectedItemId=(hit||items[0])?.id||null;
  if(pan&&r&&r.lat!=null) map.setView([r.lat,r.lng],16);
  render();
  $("#detailCard").scrollIntoView({behavior:"smooth",block:"nearest"});
};
window.selectItem=id=>{ state.selectedItemId=id; renderDetail(); };
function renderDetail(){
  const r=state.restaurants.find(x=>x.id===state.selectedId);
  if(!r){ $("#detail").innerHTML='<div class="muted small">選品項</div><p class="muted">先選店家；還沒有店家就先新增一間（可順手填第一個品項）。</p>'; return; }
  const items=state.items.filter(i=>i.restaurant_id===r.id);
  if(!items.some(i=>i.id===state.selectedItemId)) state.selectedItemId=items[0]?.id||null;
  const cur=items.find(i=>i.id===state.selectedItemId);
  const a=cur?totalsFor(cur.id):null;
  const rs=cur?visibleReviews(cur.id):[];
  $("#detail").innerHTML=`
    <h3>${esc(r.name)}<span class="tag">${r.kind==="chain"?"連鎖":esc(r.category||"餐廳")}</span></h3>
    ${(()=>{const t=totalsForRestaurant(r.id);return t.n?`<p class="muted small">店家${esc(t.text)}（${t.n} 則）</p>`:"";})()}
    ${r.kind!=="chain"&&r.address?`<p class="muted small">${esc(r.address)}</p>`:""}
    ${items.length?`
    <div class="muted small">選品項</div>
    <div class="itemChips">${items.map(i=>
      `<button type="button" class="chip ${i.id===state.selectedItemId?"active":""}" onclick="selectItem('${i.id}')">${esc(i.name)}</button>`).join("")}</div>
    <div class="item"><b>${esc(cur.name)}</b> ${cur.price!=null?`・NT$${esc(cur.price)}`:""}
      <b>${esc(a.text)}</b>（${a.n} 則）
      ${cur.description?`<div class="muted small">${esc(cur.description)}</div>`:""}
      ${rs.map(v=>`<div class="review"><b>${esc(fmtRating(v))}</b> ${esc(v.comment)}
        <div class="muted small">— ${esc(v.author_name||"食客")}・${new Date(v.created_at).toLocaleDateString("zh-TW")}
        <button type="button" class="ghost likeBtn" data-review="${v.id}">👍 ${state.likes.filter(l=>l.review_id===v.id).length}${state.user&&state.likes.some(l=>l.review_id===v.id&&l.user_id===state.user.id)?" 已讚":""}</button></div></div>`).join("")}
      ${(state.animalFilter||state.unitFilter)&&!rs.length?'<p class="muted small">這個篩選下還沒有評論。</p>':""}
      <form class="reviewForm" data-item="${cur.id}">
        <div class="muted small">給「${esc(cur.name)}」評分</div>
        <div class="row">${state.user?.hasAnimal?`<select name="animal" class="animalPick">${Object.keys(ANIMAL_NAMES).map(x=>`<option value="${x}">${x} ${ANIMAL_NAMES[x]}</option>`).join("")}</select>`:'<span class="animalPick" data-plain="1"></span>'}
        <select name="rating">${state.user?.hasAnimal?[1,0.5].map(n=>`<option value="${n}">${n}</option>`).join(""):[5,4,3,2,1].map(n=>`<option value="${n}">${"⭐".repeat(n)}</option>`).join("")}</select>
        <span class="unitLabel" style="align-self:center;font-weight:700">${state.user?.hasAnimal?"喵":""}</span>
        <button>寫評論</button></div>
        <textarea name="comment" required placeholder="寫下感想…"></textarea>
      </form></div>`
    :'<p class="muted">還沒有品項</p>'}
    <details><summary>＋ 新增品項</summary>
      <form id="itemForm">
        <input name="name" required placeholder="品項名稱 *">
        <input name="price" type="number" min="0" placeholder="價格 NT$（可留空）">
        <input name="description" placeholder="描述（可留空）">
        <button>新增品項</button>
      </form></details>`;
  document.querySelectorAll(".reviewForm").forEach(f=>{
    const pick=f.querySelector(".animalPick"), label=f.querySelector(".unitLabel");
    const plain=!state.user?.hasAnimal;
    if(!plain&&state.user?.animal&&pick.value!==undefined) pick.value=state.user.animal;
    const ratingSel=f.querySelector('select[name="rating"]');
    const sync=()=>{ label.textContent="";
      if(!plain) ratingSel.innerHTML=[1,0.5].map(n=>`<option value="${n}">${n}${unitOf(pick.value)}</option>`).join(""); };
    if(pick.tagName==="SELECT") pick.onchange=sync;
    sync();
    f.onsubmit=async e=>{
    e.preventDefault();
    if(!state.user) return needLogin();
    await addReview(f.dataset.item,+f.rating.value,f.comment.value.trim(),false,state.user?.hasAnimal?pick.value:"👤");
    };
  });
  document.querySelectorAll(".likeBtn").forEach(b=>b.onclick=()=>toggleLike(b.dataset.review));
  $("#itemForm").onsubmit=async e=>{
    e.preventDefault();
    if(!state.user) return needLogin();
    const f=e.target;
    await addItem(r.id,f.name.value.trim(),f.price.value?+f.price.value:null,f.description.value.trim());
  };
}
function needLogin(){ toast("先登入"); $("#authDialog").showModal(); }
$("#filterInput").oninput=render;
$("#kindSelect").onchange=e=>{
  $("#pinStatus").style.display=e.target.value==="chain"?"none":"";
};

/* ---------- 新增資料 ---------- */
$("#restaurantForm").onsubmit=async e=>{
  e.preventDefault();
  if(!state.user) return needLogin();
  const f=e.target, kind=f.kind.value;
  if(kind!=="chain"&&!state.pendingPin) return toast("先點地圖或按「我的位置」選位置");
  const row={kind,name:f.name.value.trim(),category:f.category.value.trim()||null,
    address:kind==="chain"?null:(state.pendingAddress||null),
    lat:kind==="chain"?null:state.pendingPin.lat,lng:kind==="chain"?null:state.pendingPin.lng};
  try{
    if(live){
      const {data,error}=await sb.from("restaurants").insert({...row,created_by:state.user.id}).select().single();
      if(error) throw error; state.selectedId=data.id;
    }else{
      const rec={id:uid(),...row}; demo.restaurants.unshift(rec); demoSave(); state.selectedId=rec.id;
    }
    const firstItem=f.firstItem.value.trim();
    f.reset(); $("#pinStatus").style.display="";
    state.pendingPin=null; state.pendingAddress="";
    if(pendingMarker){ pendingMarker.remove(); pendingMarker=null; }
    updatePinStatus();
    state.selectedItemId=null;
    await loadData();
    if(firstItem&&state.selectedId) await addItem(state.selectedId,firstItem,null,"");
    else toast("店家已新增");
  }catch(err){ toast("新增失敗："+err.message); }
};
async function addItem(restaurantId,name,price,description){
  try{
    if(live){
      const {data,error}=await sb.from("menu_items").insert(
        {restaurant_id:restaurantId,name,price,description:description||null,created_by:state.user.id}).select().single();
      if(error) throw error;
      state.selectedItemId=data.id;
    }else{ const rec={id:uid(),restaurant_id:restaurantId,name,price,description};
      demo.items.push(rec); demoSave(); state.selectedItemId=rec.id; }
    await loadData(); toast("品項已新增");
  }catch(err){ toast("新增品項失敗："+err.message); }
}
async function toggleLike(reviewId){
  if(!state.user) return needLogin();
  try{
    const mine=state.likes.some(l=>l.review_id===reviewId&&l.user_id===state.user.id);
    if(live){
      const q=mine?sb.from("review_likes").delete().eq("review_id",reviewId).eq("user_id",state.user.id)
                  :sb.from("review_likes").insert({review_id:reviewId,user_id:state.user.id});
      const {error}=await q; if(error) throw error;
    }else{
      demo.likes=demo.likes||[];
      demo.likes=mine?demo.likes.filter(l=>!(l.review_id===reviewId&&l.user_id===state.user.id))
                     :[...demo.likes,{review_id:reviewId,user_id:state.user.id}];
      demoSave();
    }
    await loadData();
  }catch(err){ toast("按讚失敗："+err.message); }
}
async function addReview(itemId,rating,comment,anonymous,animal){ const unit=animal==="👤"?"星":unitOf(animal);
  try{
    if(live){
      if(anonymous){
        const {error}=await sb.from("reviews").insert(
          {menu_item_id:itemId,user_id:null,is_anonymous:true,rating,animal_emoji:animal,rating_unit:unit,comment});
        if(error) throw error;
      }else{
        const {error}=await sb.from("reviews").upsert(
          {menu_item_id:itemId,user_id:state.user.id,is_anonymous:false,rating,animal_emoji:animal,rating_unit:unit,comment},
          {onConflict:"menu_item_id,user_id"});
        if(error) throw error;
      }
    }else if(anonymous){
      demo.reviews.unshift({id:uid(),menu_item_id:itemId,user_id:null,is_anonymous:true,rating,animal_emoji:animal,rating_unit:unit,comment,
        author_name:"🎭 匿名食客",created_at:new Date().toISOString()});
      demoSave();
    }else{
      demo.reviews=demo.reviews.filter(v=>!(v.menu_item_id===itemId&&v.user_id===state.user.id));
      demo.reviews.unshift({id:uid(),menu_item_id:itemId,user_id:state.user.id,is_anonymous:false,rating,animal_emoji:animal,rating_unit:unit,comment,
        author_name:state.user.name,created_at:new Date().toISOString()});
      demoSave();
    }
    if(anonymous){
      const done=JSON.parse(localStorage.getItem("food-anon-reviewed")||"[]");
      if(!done.includes(itemId)){ done.push(itemId);
        localStorage.setItem("food-anon-reviewed",JSON.stringify(done)); }
    }
    await loadData(); toast("評論已送出");
  }catch(err){ toast("評論失敗："+err.message); }
}

/* ---------- 帳號 ---------- */
let authAction="login";
$("#loginBtn").onclick=()=>authAction="login";
$("#registerBtn").onclick=()=>authAction="register";
$("#cancelAuthBtn").onclick=()=>authAction="cancel";
$("#authForm").onsubmit=async e=>{
  if(authAction==="cancel") return;
  e.preventDefault();
  const f=e.target,username=f.username.value.trim().toLowerCase(),password=f.password.value,
        animal=inviteToken?(inviteAnimal||f.animal.value):"👤",name=f.displayName.value.trim()||username;
  // 不用 Gmail：Supabase Auth 內部需要一個 email 格式的識別碼，
  // 用帳號名稱組一個站內假地址，不寄信、不是任何人的信箱。
  const email=username+"@invite.local";
  try{
    if(!/^[a-z0-9_]{3,20}$/.test(username)) throw new Error("帳號名稱請用英數字或底線，3–20 字");
    if(live){
      if(authAction==="register"){
        const {data,error}=await sb.auth.signUp({email,password,
          options:{data:{display_name:name,username,animal_emoji:animal,invite_code:inviteToken||null}}});
        if(error) throw new Error(error.message.includes("invite")?"邀請連結無效、已用完或已過期，請向管理員索取新的邀請連結":error.message);
        toast(data.session?"註冊成功，已登入":"註冊成功，請登入");
      }else{
        const {error}=await sb.auth.signInWithPassword({email,password});
        if(error) throw new Error("帳號名稱或密碼不正確");
        toast("登入成功");
      }
    }else{
      const hash=await sha256(username+":"+password);
      if(authAction==="register"){
        if(demo.users.some(u=>u.username===username)) throw new Error("這個帳號名稱已被使用，請直接登入或換一個");
        const hasAnimal=!!inviteToken;
        const user={id:uid(),username,name,animal,hasAnimal,hash}; demo.users.push(user);
        demo.session={id:user.id,username,animal,hasAnimal,name:(hasAnimal?animal+" ":"")+name}; toast("註冊成功，已登入（示範模式）");
      }else{
        const user=demo.users.find(u=>u.username===username&&u.hash===hash);
        if(!user) throw new Error("帳號名稱或密碼不正確（示範模式帳號只存在這台裝置）");
        demo.session={id:user.id,username,animal:user.animal,hasAnimal:!!user.hasAnimal,name:(user.hasAnimal?(user.animal||"🐾")+" ":"")+user.name}; toast("登入成功");
      }
      demoSave();
    }
    $("#authDialog").close(); await loadData();
  }catch(err){ $("#authMsg").textContent=err.message; }
};
async function logout(){
  if(live) await sb.auth.signOut(); else { demo.session=null; demoSave(); }
  await loadData(); toast("已登出");
}
if(live) sb.auth.onAuthStateChange(()=>loadData().catch(()=>{}));

$("#animalFilter").innerHTML='<option value="">全部動物</option>'
  +[...new Set(Object.values(ANIMAL_SPECIES))].map(sp=>`<option value="sp:${sp}">只看${sp}類</option>`).join("")
  +Object.keys(ANIMAL_NAMES).map(a=>`<option value="${a}">只看 ${a} ${ANIMAL_NAMES[a]}</option>`).join("");
$("#unitFilter").innerHTML='<option value="">全部叫聲</option>'
  +[...new Set(Object.values(ANIMAL_UNITS))].filter(u=>u!=="分")
    .map(u=>`<option value="${u}">只看「${u}」</option>`).join("");
$("#animalFilter").onchange=e=>{ state.animalFilter=e.target.value; render(); };
$("#unitFilter").onchange=e=>{ state.unitFilter=e.target.value; render(); };

async function makeInviteLink(){
  try{
    const animal=$("#inviteAnimal")?.value||"🐈‍⬛";
    const code="inv-"+[...crypto.getRandomValues(new Uint8Array(12))].map(b=>b.toString(16).padStart(2,"0")).join("");
    if(live){
      const {error}=await sb.from("invites").insert({code,note:"animal invite link",max_uses:1,animal_emoji:animal});
      if(error) throw error;
    }
    const link=location.origin+location.pathname+"?invite="+code+"&animal="+encodeURIComponent(animal);
    try{ await navigator.clipboard.writeText(link); toast(`邀請連結已複製（${animal} ${ANIMAL_NAMES[animal]||""}）`); }
    catch{ prompt("邀請連結：",link); }
  }catch(err){ toast("產生邀請連結失敗："+err.message); }
}
if(inviteToken){
  const b=$("#inviteBanner");
  if(b){ b.hidden=false;
    if(inviteAnimal&&ANIMAL_NAMES[inviteAnimal])
      b.textContent=`🎉 你被邀請成為 ${inviteAnimal} ${ANIMAL_NAMES[inviteAnimal]}`;
  }
  const af=$("#animalField");
  if(af){ if(inviteAnimal){ af.value=inviteAnimal; af.hidden=true; } else af.hidden=false; }
}
loadData().catch(err=>{ toast("載入失敗："+err.message); render(); });
