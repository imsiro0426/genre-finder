const clientInput=document.querySelector("#clientId");
const queryInput=document.querySelector("#query");
const results=document.querySelector("#results");
const statusEl=document.querySelector("#status");
const saveMessage=document.querySelector("#saveMessage");
clientInput.value=localStorage.getItem("genrefinder_client_id")||"";

document.querySelector("#openSettings").onclick=()=>{document.querySelector("#sidebar").classList.add("open");document.querySelector("#overlay").classList.add("show")};
function closeSettings(){document.querySelector("#sidebar").classList.remove("open");document.querySelector("#overlay").classList.remove("show")}
document.querySelector("#closeSettings").onclick=closeSettings;
document.querySelector("#overlay").onclick=closeSettings;
document.querySelector("#saveClient").onclick=()=>{
  const id=clientInput.value.trim();
  if(!id){saveMessage.textContent="Client ID를 입력해주세요.";return}
  localStorage.setItem("genrefinder_client_id",id);
  saveMessage.textContent="저장되었습니다.";
  statusEl.textContent="Client ID가 저장되었습니다. 이제 음악을 검색해보세요.";
  closeSettings();
};
document.querySelector("#searchBtn").onclick=search;
queryInput.addEventListener("keydown",e=>{if(e.key==="Enter")search()});

function randomString(bytes=24){const a=new Uint8Array(bytes);crypto.getRandomValues(a);return [...a].map(x=>x.toString(16).padStart(2,"0")).join("")}
async function sha256(str){return crypto.subtle.digest("SHA-256",new TextEncoder().encode(str))}
function base64url(buffer){return btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")}

async function getToken(clientId){
  const cached=sessionStorage.getItem("spotify_token"),exp=Number(sessionStorage.getItem("spotify_exp")||0);
  if(cached&&Date.now()<exp)return cached;

  const params=new URLSearchParams(location.search);
  const code=params.get("code"),returnedState=params.get("state");
  const redirectUri=location.origin+location.pathname;

  if(!code){
    const verifier=base64url(crypto.getRandomValues(new Uint8Array(64)));
    const challenge=base64url(await sha256(verifier));
    const state=randomString(24);
    sessionStorage.setItem("pkce_verifier",verifier);
    sessionStorage.setItem("oauth_state",state);

    const auth=new URL("https://accounts.spotify.com/authorize");
    auth.searchParams.set("client_id",clientId);
    auth.searchParams.set("response_type","code");
    auth.searchParams.set("redirect_uri",redirectUri);
    auth.searchParams.set("code_challenge_method","S256");
    auth.searchParams.set("code_challenge",challenge);
    auth.searchParams.set("state",state);
    location.href=auth.toString();
    throw new Error("oauth_redirect");
  }

  const savedState=sessionStorage.getItem("oauth_state");
  const verifier=sessionStorage.getItem("pkce_verifier");
  if(!savedState||!verifier||returnedState!==savedState)throw new Error("Spotify 로그인 상태가 만료되었습니다. 설정에서 Client ID를 다시 저장한 뒤 검색해주세요.");

  const body=new URLSearchParams({client_id:clientId,grant_type:"authorization_code",code,redirect_uri:redirectUri,code_verifier:verifier});
  const r=await fetch("https://accounts.spotify.com/api/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body});
  const data=await r.json();
  if(!r.ok)throw new Error(data.error_description||data.error||"Spotify 인증에 실패했습니다.");

  sessionStorage.removeItem("pkce_verifier");sessionStorage.removeItem("oauth_state");
  sessionStorage.setItem("spotify_token",data.access_token);
  sessionStorage.setItem("spotify_exp",String(Date.now()+Math.max(60,data.expires_in-60)*1000));
  history.replaceState({},document.title,redirectUri);
  return data.access_token;
}

async function search(){
  const q=queryInput.value.trim(),clientId=localStorage.getItem("genrefinder_client_id");
  if(!q)return;
  if(!clientId){statusEl.textContent="오른쪽 위 ⚙ 설정에서 Spotify Client ID를 등록해주세요.";document.querySelector("#sidebar").classList.add("open");document.querySelector("#overlay").classList.add("show");return}
  results.innerHTML='<div class="loading">Spotify에서 검색 중...</div>';statusEl.textContent="잠시만 기다려주세요.";
  try{
    const token=await getToken(clientId);
    const url=new URL("https://api.spotify.com/v1/search");
    url.searchParams.set("type","track");url.searchParams.set("limit","10");url.searchParams.set("q",q);
    const r=await fetch(url,{headers:{Authorization:"Bearer "+token}});
    const data=await r.json();
    if(!r.ok)throw new Error(data.error?.message||`Spotify API 오류 (${r.status})`);
    render(data.tracks?.items||[]);
    statusEl.textContent=`${data.tracks?.items?.length||0}개의 검색 결과`;
  }catch(err){
    if(err.message==="oauth_redirect")return;
    console.error(err);
    results.innerHTML=`<div class="empty">${escapeHtml(err.message)}<br><br>Spotify 앱의 Client ID와 Redirect URI가 사이트 주소와 정확히 일치하는지 확인해주세요.</div>`;
    statusEl.textContent="Spotify 연결에 실패했습니다.";
  }
}

async function getArtistGenres(artistId,token){
  try{
    const r=await fetch("https://api.spotify.com/v1/artists/"+encodeURIComponent(artistId),{headers:{Authorization:"Bearer "+token}});
    if(!r.ok)return[];
    const data=await r.json();
    return Array.isArray(data.genres)?data.genres:[];
  }catch{return[]}
}

async function render(items){
  if(!items.length){results.innerHTML='<div class="empty">검색 결과가 없습니다.</div>';return}
  const token=sessionStorage.getItem("spotify_token");results.innerHTML="";
  for(const t of items){
    const genres=await getArtistGenres(t.artists[0].id,token);
    const el=document.createElement("article");el.className="track";
    const img=t.album?.images?.[1]?.url||t.album?.images?.[0]?.url||"";
    el.innerHTML=`<img class="cover" src="${escapeHtml(img)}" alt="">
    <div><div class="name">${escapeHtml(t.name)}</div><div class="artist">${escapeHtml(t.artists.map(a=>a.name).join(", "))}</div>
    <div class="genres">${genres.length?genres.slice(0,5).map(g=>`<span class="genre">${escapeHtml(g)}</span>`).join(""):'<span class="genre">장르 정보 없음</span>'}</div></div>
    <a class="open" href="${escapeHtml(t.external_urls.spotify)}" target="_blank" rel="noopener">Spotify 열기</a>`;
    results.appendChild(el);
  }
}
function escapeHtml(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]))}
