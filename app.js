// 1) Pegá estos datos desde Supabase > Project Settings > API.
const SUPABASE_URL = "https://gpzgksufxrqshijqhftv.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_fiE-33iySGunyLQS1sH0Uw_2i3-8iv3";
const configured = SUPABASE_URL.startsWith("https://") && !SUPABASE_ANON_KEY.startsWith("PEGAR_");
const client = configured ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

const $ = id => document.getElementById(id);
let mode = "signup", user = null, game = null, currentQuestion = null, selected = false;
let score = 0, streak = 0, difficulty = 1, answeredCount = 0, usedIds = new Set();

function message(el, text, kind="muted"){el.textContent=text;el.className=kind+" small";}
function show(id, yes=true){$(id).classList.toggle("hidden",!yes);}
function setMode(next){
  mode=next;
  $("authTitle").textContent=next==="signup"?"Crear cuenta":"Iniciar sesión";
  $("authSubmit").textContent=next==="signup"?"Crear cuenta":"Entrar";
  $("username").parentElement.classList.toggle("hidden",next==="login");
  $("username").required=next==="signup";
  $("signupTab").className=next==="signup"?"":"secondary";
  $("loginTab").className=next==="login"?"":"secondary";
  message($("authMessage"),"");
}
$("signupTab").onclick=()=>setMode("signup");$("loginTab").onclick=()=>setMode("login");

async function boot(){
 if(!configured){$("setup").classList.remove("hidden");message($("authMessage"),"Falta configurar Supabase. Seguí los pasos de LEEME.txt.");return;}
 const {data:{session}}=await client.auth.getSession();
 if(session) await enterApp(session.user);
 client.auth.onAuthStateChange((_event,session)=>{if(session) enterApp(session.user);else leaveApp();});
}
async function enterApp(authUser){
 user=authUser;show("auth",false);show("app",true);show("setup",false);
 const {data:profile}=await client.from("profiles").select("username").eq("id",user.id).maybeSingle();
 $("userArea").textContent=profile?.username ? "@"+profile.username : user.email;
 await refreshRankings();
}
function leaveApp(){user=null;show("app",false);show("auth",true);$("userArea").textContent="Sin iniciar sesión";}
$("authForm").onsubmit=async e=>{
 e.preventDefault();if(!client)return;
 const email=$("email").value.trim(),password=$("password").value,username=$("username").value.trim();
 message($("authMessage"),"Procesando...");
 if(mode==="signup"){
  if(!/^[a-zA-Z0-9_]{3,18}$/.test(username)){message($("authMessage"),"El usuario debe tener 3-18 caracteres: letras, números o _","error");return;}
  
const {data,error}=await client.auth.signUp({
  email,
  password,
  options: {
    emailRedirectTo: "https://donatoo0616.github.io/trivia-global/",
    data: { username }
  }
});
  if(error){message($("authMessage"),error.message,"error");return;}
  if(data.session) await enterApp(data.user); else message($("authMessage"),"Cuenta creada. Revisá tu correo para confirmar el registro.","success");
 }else{
  const {data,error}=await client.auth.signInWithPassword({email,password});
  if(error){message($("authMessage"),error.message,"error");return;}
  await enterApp(data.user);
 }
};
$("logout").onclick=async()=>client.auth.signOut();

const labels={1:"Fácil",2:"Media",3:"Difícil",4:"Experto",5:"Maestro"};
function updateStats(){$("currentScore").textContent=score;$("streak").textContent=streak;$("difficulty").textContent=labels[difficulty];$("progress").style.width=Math.min(100,streak*10)+"%";}
async function startGame(){
 score=0;streak=0;difficulty=1;answeredCount=0;usedIds=new Set();selected=false;updateStats();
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
 let candidates=(pool||[]).filter(q=>!seen.has(q.id)&&!usedIds.has(q.id));
 if(!candidates.length && difficulty<5){
   difficulty++;updateStats();return nextQuestion();
 }
 if(!candidates.length){endGame("¡Te quedaste sin preguntas nuevas de esta dificultad!");return;}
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
  score=data.new_score;streak=data.new_streak;difficulty=Math.min(5,1+Math.floor(streak/5));updateStats();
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
boot();
