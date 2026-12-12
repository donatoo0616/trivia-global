// 1) Pegá estos datos desde Supabase > Project Settings > API.
const SUPABASE_URL = "https://gpzgksufxrqshijqhftv.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_fiE-33iySGunyLQS1sH0Uw_2i3-8iv3";
const configured = SUPABASE_URL.startsWith("https://") && !SUPABASE_ANON_KEY.startsWith("PEGAR_");
const client = configured ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

const $ = id => document.getElementById(id);
let user = null, game = null, currentQuestion = null, selected = false;
let score = 0, streak = 0, difficulty = 1, answeredCount = 0, usedIds = new Set();
const SETTINGS_KEY = "triviaGlobalSettings";
const themes = {
 midnight: {bg:"#090d18",glow:"#1b2c50",panel:"#121a2b",panel2:"#18233a",line:"#283653",txt:"#f3f6ff",muted:"#9ba9c4",blue:"#6d8cff",cyan:"#51d8df"},
 purple: {bg:"#100b1b",glow:"#38205b",panel:"#211632",panel2:"#302044",line:"#49335f",txt:"#faf5ff",muted:"#c3afd8",blue:"#a78bfa",cyan:"#e0aaff"},
 forest: {bg:"#081610",glow:"#174a32",panel:"#10251b",panel2:"#193528",line:"#2c513d",txt:"#f0fff5",muted:"#a8c8b2",blue:"#55a879",cyan:"#7ee0b1"},
 wine: {bg:"#1a0b12",glow:"#572039",panel:"#2a1420",panel2:"#3b1d2c",line:"#5a3044",txt:"#fff4f7",muted:"#d0aab8",blue:"#c05b83",cyan:"#f19aba"},
 ocean: {bg:"#07151d",glow:"#14506a",panel:"#102631",panel2:"#183744",line:"#28505e",txt:"#f0fbff",muted:"#a5c4cf",blue:"#4e9fc2",cyan:"#6ddbe0"}
};
let settings = {musicEnabled:false, musicVolume:25, backgroundTheme:"midnight"};
let audioContext = null, masterGain = null, musicTimer = null, musicStep = 0;

function message(el, text, kind="muted"){el.textContent=text;el.className=kind+" small";}
function show(id, yes=true){$(id).classList.toggle("hidden",!yes);}
function validUsername(name){return /^[a-zA-Z0-9_]{3,18}$/.test(name);}
function loadSettings(){
 try{const saved=JSON.parse(localStorage.getItem(SETTINGS_KEY)||"{}");settings={...settings,...saved};}catch{}
 if(!themes[settings.backgroundTheme])settings.backgroundTheme="midnight";
 settings.musicVolume=Math.max(0,Math.min(100,Number(settings.musicVolume)||0));
 applyTheme();
}
function saveSettings(){try{localStorage.setItem(SETTINGS_KEY,JSON.stringify(settings));}catch{}}
function applyTheme(){const t=themes[settings.backgroundTheme]||themes.midnight;for(const [key,value] of Object.entries(t))document.documentElement.style.setProperty("--"+key,value);}
function syncSettingsUI(){
 $("musicEnabled").checked=settings.musicEnabled;
 $("musicVolume").value=settings.musicVolume;
 $("volumeLabel").textContent=settings.musicVolume+"%";
 $("backgroundTheme").value=settings.backgroundTheme;
}
function playTone(frequency, start, duration, type="square", volume=0.18){
 if(!audioContext||!masterGain)return;
 const osc=audioContext.createOscillator(), gain=audioContext.createGain();
 osc.type=type;osc.frequency.setValueAtTime(frequency,start);
 gain.gain.setValueAtTime(0.0001,start);gain.gain.exponentialRampToValueAtTime(Math.max(0.0002,volume),start+0.018);gain.gain.exponentialRampToValueAtTime(0.0001,start+duration);
 osc.connect(gain);gain.connect(masterGain);osc.start(start);osc.stop(start+duration+0.03);
}
function musicTick(){
 if(!audioContext||!settings.musicEnabled)return;
 const melody=[659,784,988,784,587,698,880,698,523,659,784,659,587,698,880,698];
 const bass=[131,147,165,147];
 const now=audioContext.currentTime+0.025;
 playTone(melody[musicStep%melody.length],now,0.19,"square",0.13);
 if(musicStep%4===0)playTone(bass[Math.floor(musicStep/4)%bass.length],now,0.48,"triangle",0.10);
 musicStep++;
}
async function startMusic(){
 if(!settings.musicEnabled)return;
 const AudioCtx=window.AudioContext||window.webkitAudioContext;
 if(!AudioCtx)return;
 if(!audioContext){audioContext=new AudioCtx();masterGain=audioContext.createGain();masterGain.gain.value=settings.musicVolume/100;masterGain.connect(audioContext.destination);}
 if(audioContext.state==="suspended")await audioContext.resume();
 if(musicTimer===null){musicStep=0;musicTick();musicTimer=setInterval(musicTick,240);}
}
function updateMusicVolume(){if(masterGain)masterGain.gain.setTargetAtTime(settings.musicEnabled?settings.musicVolume/100:0,audioContext.currentTime,0.04);}
function stopMusic(){if(musicTimer!==null){clearInterval(musicTimer);musicTimer=null;}updateMusicVolume();}
function openSettings(){
 show("settingsPanel",true);document.body.classList.add("modal-open");$("settingsClose").focus();
}
function closeSettings(){
 const panel=$("settingsPanel");
 if(panel)panel.classList.add("hidden");
 document.body.classList.remove("modal-open");
 const toggle=$("settingsToggle");
 if(toggle && !toggle.classList.contains("hidden"))toggle.focus();
}
function setupSettings(){
 loadSettings();syncSettingsUI();
 $("settingsToggle").onclick=openSettings;
 $("settingsClose").addEventListener("click",e=>{e.preventDefault();e.stopPropagation();closeSettings();});
 $("settingsPanel").addEventListener("click",e=>{if(e.target===$("settingsPanel"))closeSettings();});
 document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("settingsPanel").classList.contains("hidden"))closeSettings();});
 $("musicEnabled").onchange=async()=>{settings.musicEnabled=$("musicEnabled").checked;saveSettings();if(settings.musicEnabled){await startMusic();updateMusicVolume();}else stopMusic();};
 $("musicVolume").oninput=()=>{settings.musicVolume=Number($("musicVolume").value);$("volumeLabel").textContent=settings.musicVolume+"%";saveSettings();updateMusicVolume();};
 $("backgroundTheme").onchange=()=>{settings.backgroundTheme=$("backgroundTheme").value;applyTheme();saveSettings();};
}



async function boot(){
 if(!configured){$("setup").classList.remove("hidden");message($("authMessage"),"Falta configurar Supabase. Seguí los pasos de LEEME.txt.");return;}
 show("setup",false);
 const {data:{session}}=await client.auth.getSession();
 if(session) await enterApp(session.user);
 else show("auth",true);
 client.auth.onAuthStateChange((_event,session)=>{if(session) enterApp(session.user);else leaveApp();});
}
async function enterApp(authUser){
 user=authUser;show("auth",false);show("app",true);show("setup",false);show("settingsToggle",true);
 const {data:profile}=await client.from("profiles").select("username").eq("id",user.id).maybeSingle();
 $("userArea").textContent=profile?.username ? "@"+profile.username : "Jugador";
 await refreshRankings();
}
function leaveApp(){user=null;show("app",false);show("auth",true);show("settingsToggle",false);$("userArea").textContent="Sin iniciar sesión";stopMusic();}

$("authForm").onsubmit=async e=>{
 e.preventDefault();
 if(!client)return;
 const username=$("username").value.trim();
 if(!validUsername(username)){
  message($("authMessage"),"Usá entre 3 y 18 caracteres: letras, números o _.","error");
  return;
 }
 message($("authMessage"),"Preparando tu partida...");
 const {data,error}=await client.auth.signInAnonymously({options:{data:{username}}});
 if(error){
  const text=error.message||"No se pudo crear el jugador.";
  message($("authMessage"),/duplicate|unique|profiles_username/i.test(text)?"Ese nombre ya está ocupado. Elegí otro.":text,"error");
  return;
 }
 if(data.user) await enterApp(data.user);
};


const labels={1:"Fácil",2:"Media",3:"Difícil",4:"Experto",5:"Maestro"};
function updateStats(){$("currentScore").textContent=score;$("streak").textContent=streak;$("difficulty").textContent=labels[difficulty];$("progress").style.width=(difficulty===5?100:(streak%10)*10)+"%";}
async function startGame(){
 score=0;streak=0;difficulty=1;answeredCount=0;usedIds=new Set();selected=false;updateStats();if(settings.musicEnabled)startMusic();
 const {data,error}=await client.from("games").insert({user_id:user.id,score:0,finished:false}).select().single();
 if(error){alert("No se pudo iniciar la partida: "+error.message);return;}
 game=data;show("gameIntro",false);show("gameOver",false);show("gameArea",true);await nextQuestion();
}
$("startGame").onclick=startGame;$("playAgain").onclick=startGame;
async function nextQuestion(){
 selected=false;$("answerMessage").textContent="";show("continue",false);
 const {data:history,error:historyError}=await client.from("question_history").select("question_id").eq("user_id",user.id);
 if(historyError){endGame("No se pudo consultar tu historial.");return;}
 const seen=new Set((history||[]).map(x=>x.question_id));
 const {data:pool,error}=await client.from("questions").select("id,category,difficulty,prompt,options").eq("difficulty",difficulty).eq("active",true).limit(250);
 if(error){endGame("No se pudieron cargar las preguntas.");return;}
 const allAtLevel=(pool||[]).filter(q=>!usedIds.has(q.id));
 let candidates=allAtLevel.filter(q=>!seen.has(q.id));
 // Si ya respondió todas las preguntas nuevas de este nivel en partidas anteriores,
 // permite reutilizarlas, pero nunca repite una pregunta dentro de la misma partida.
 if(!candidates.length)candidates=allAtLevel;
 if(!candidates.length){endGame("No hay preguntas cargadas para esta dificultad. La partida terminó.");return;}
 currentQuestion=candidates[Math.floor(Math.random()*candidates.length)];
 usedIds.add(currentQuestion.id);answeredCount++;
 $("questionMeta").textContent=`Pregunta ${answeredCount} · ${currentQuestion.category} · ${labels[difficulty]}`;
 $("questionText").textContent=currentQuestion.prompt;$("options").innerHTML="";
 currentQuestion.options.forEach((opt,index)=>{
  const b=document.createElement("button");b.className="option";b.textContent=opt;b.onclick=()=>answer(index,b);$("options").appendChild(b);
 });
}
async function answer(index,button){
 if(selected)return;selected=true;
 const {data,error}=await client.rpc("submit_trivia_answer",{p_game_id:game.id,p_question_id:currentQuestion.id,p_answer_index:index});
 if(error){message($("answerMessage"),"No se pudo guardar la respuesta: "+error.message,"error");selected=false;return;}
 [...$("options").children].forEach((b,i)=>{b.disabled=true;if(i===data.correct_index)b.classList.add("correct");});
 if(data.is_correct){
  score=data.new_score;streak=data.new_streak;difficulty=Math.min(5,1+Math.floor(streak/10));updateStats();
  message($("answerMessage"),`¡Correcto! +${data.points_earned} puntos.`,"success");
  show("continue",true);
 }else{
  streak=0;updateStats();message($("answerMessage"),"Respuesta incorrecta. La partida terminó.","error");
  setTimeout(()=>endGame("Puntuación final: "+score+" puntos."),1100);
 }
}
$("continue").onclick=nextQuestion;
async function endGame(text){
 show("gameArea",false);show("gameIntro",false);show("gameOver",true);
 $("finalText").textContent=text;
 if(game){await client.from("games").update({finished:true,finished_at:new Date().toISOString()}).eq("id",game.id);}
 game=null;await refreshRankings();
}
async function refreshRankings(){
 const [{data:best,error:e1},{data:total,error:e2}]=await Promise.all([
  client.from("leaderboard_best").select("*").order("best_score",{ascending:false}).limit(20),
  client.from("leaderboard_total").select("*").order("total_score",{ascending:false}).limit(20)
 ]);
 $("bestRanking").innerHTML=e1?"No se pudo cargar.":renderRanking(best||[],"best_score");
 $("totalRanking").innerHTML=e2?"No se pudo cargar.":renderRanking(total||[],"total_score");
}
function renderRanking(rows,field){
 if(!rows.length)return '<p class="muted">Todavía no hay puntuaciones. ¡Sé el primero!</p>';
 return rows.map((r,i)=>`<div class="rankrow"><div class="place">#${i+1}</div><div><b>${escapeHtml(r.username||"Jugador")}</b></div><div class="score">${Number(r[field]||0).toLocaleString("es-AR")} pts</div></div>`).join("");
}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
setupSettings();
boot();
