const qs = new URLSearchParams(location.search);
const storedClientId = localStorage.getItem("genrefinder_client_id") || "";
const clientInput = document.querySelector("#clientId");
const queryInput = document.querySelector("#query");
const results = document.querySelector("#results");
const statusEl = document.querySelector("#status");

clientInput.value = storedClientId;

document.querySelector("#saveClient").onclick = () => {
  const id = clientInput.value.trim();
  if (!id) return;
  localStorage.setItem("genrefinder_client_id", id);
  statusEl.textContent = "Client ID가 저장되었습니다. 검색해보세요.";
};

document.querySelector("#searchBtn").onclick = search;
queryInput.addEventListener("keydown", e => { if(e.key === "Enter") search(); });

async function search(){
  const q = queryInput.value.trim();
  const clientId = localStorage.getItem("genrefinder_client_id");
  if(!q) return;
  if(!clientId){
    document.querySelector("#setup").scrollIntoView({behavior:"smooth"});
    statusEl.textContent = "먼저 Spotify Client ID를 설정해주세요.";
    return;
  }
  results.innerHTML = '<div class="loading">Spotify에서 검색 중...</div>';
  try{
    const token = await getToken(clientId);
    const r = await fetch("https://api.spotify.com/v1/search?type=track&limit=12&q="+encodeURIComponent(q),{
      headers:{Authorization:"Bearer "+token}
    });
    if(!r.ok) throw new Error("Spotify API 오류");
    const data = await r.json();
    render(data.tracks?.items || []);
  }catch(err){
    results.innerHTML = '<div class="empty">검색에 실패했습니다. Client ID와 Redirect URI 설정을 확인해주세요.</div>';
    console.error(err);
  }
}

function randomState(){
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return [...a].map(x=>x.toString(16).padStart(2,"0")).join("");
}

async function sha256(str){
  const data = new TextEncoder().encode(str);
  return crypto.subtle.digest("SHA-256", data);
}

function base64url(buffer){
  return btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}

async function getToken(clientId){
  const saved = sessionStorage.getItem("spotify_token");
  const exp = Number(sessionStorage.getItem("spotify_exp")||0);
  if(saved && Date.now()<exp) return saved;

  const verifier = base64url(crypto.getRandomValues(new Uint8Array(64)));
  const challenge = base64url(await sha256(verifier));
  const state = randomState();
  sessionStorage.setItem("pkce_verifier",verifier);
  sessionStorage.setItem("oauth_state",state);

  const redirect = location.origin + location.pathname;
  const url = new URL("https://accounts.spotify.com/authorize");
  url.searchParams.set("client_id",clientId);
  url.searchParams.set("response_type","code");
  url.searchParams.set("redirect_uri",redirect);
  url.searchParams.set("scope","user-read-private");
  url.searchParams.set("code_challenge_method","S256");
  url.searchParams.set("code_challenge",challenge);
  url.searchParams.set("state",state);

  if(!qs.get("code")){
    location.href=url.toString();
    throw new Error("redirect");
  }

  const code = qs.get("code");
  if(qs.get("state") !== state) throw new Error("state mismatch");
  const body = new URLSearchParams({
    client_id:clientId,grant_type:"authorization_code",code,
    redirect_uri:redirect,code_verifier:verifier
  });
  const r = await fetch("https://accounts.spotify.com/api/token",{
    method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body
  });
  const data=await r.json();
  if(!r.ok) throw new Error(data.error_description||"token error");
  sessionStorage.setItem("spotify_token",data.access_token);
  sessionStorage.setItem("spotify_exp",String(Date.now()+(data.expires_in-60)*1000));
  history.replaceState({},document.title,redirect);
  return data.access_token;
}

async function getArtistGenres(artistId, token){
  try{
    const r=await fetch("https://api.spotify.com/v1/artists/"+artistId,{
      headers:{Authorization:"Bearer "+token}
    });
    if(!r.ok) return [];
    return (await r.json()).genres || [];
  }catch{return []}
}

async function render(items){
  if(!items.length){results.innerHTML='<div class="empty">검색 결과가 없습니다.</div>';return;}
  const token=sessionStorage.getItem("spotify_token");
  results.innerHTML="";
  for(const t of items){
    const genres=await getArtistGenres(t.artists[0].id,token);
    const el=document.createElement("article");
    el.className="track";
    const img=t.album?.images?.[1]?.url || t.album?.images?.[0]?.url || "";
    el.innerHTML=`
      <img class="cover" src="${img}" alt="">
      <div>
        <div class="name">${escapeHtml(t.name)}</div>
        <div class="artist">${escapeHtml(t.artists.map(a=>a.name).join(", "))}</div>
        <div class="genres">${genres.length?genres.slice(0,5).map(g=>`<span class="genre">${escapeHtml(g)}</span>`).join(""):'<span class="genre">장르 정보 없음</span>'}</div>
      </div>
      <a class="open" href="${t.external_urls.spotify}" target="_blank" rel="noopener">Spotify 열기</a>`;
    results.appendChild(el);
  }
}

function escapeHtml(s){
  return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));
}
