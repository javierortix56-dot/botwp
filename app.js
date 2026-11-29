// App del asistente: una sola página (sin dependencias ni build) que se instala
// en el iPhone desde Safari («Agregar a inicio»). Lee y escribe por /api/* con
// la misma cookie del panel. Mismo lenguaje visual que FinanzasClaude: paleta
// nórdica, superficies de vidrio, dock flotante con botón central, tarjeta
// héroe, hojas que suben desde abajo y gráficos SVG propios.
// Pantallas: Hoy, Pendientes, Cumples, Análisis; el botón central abre el
// asistente (nuevo pendiente o pregunta) y el engranaje, Ajustes.
// Todo dato del servidor pasa por esc() antes de entrar al DOM, salvo los
// campos *html, que el servidor ya convierte con htmlDesdeTexto.
const fs = require('fs');
const path = require('path');

let ICONO_PNG = Buffer.alloc(0);
try {
  ICONO_PNG = fs.readFileSync(path.join(__dirname, 'app-icono.png'));
} catch {}

function manifiesto(startUrl = '/app') {
  return {
    name: 'Asistente de JO',
    short_name: 'Asistente',
    start_url: startUrl,
    scope: '/',
    display: 'standalone',
    background_color: '#f3f1ec',
    theme_color: '#f3f1ec',
    lang: 'es',
    icons: [{ src: '/icono.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }],
  };
}

const CSS = `
:root{
  --bg:#f3f1ec;--fg:#1f2328;--surface:#fff;--primary:#2f5363;--primary-2:#4a7487;
  --ok:#4e7d5b;--bad:#b4533f;--warn:#b8873b;--info:#4a7487;
  --hero-1:#34505e;--hero-2:#26363f;--hero-3:#1e2b33;
  --glass:rgba(255,255,255,.72);--glass-strong:rgba(255,255,255,.9);--sheet:rgba(251,250,247,.97);
  --glass-border:rgba(255,255,255,.8);--hairline:rgba(31,35,40,.07);
  --shadow-soft:0 1px 2px rgba(31,35,40,.04),0 8px 24px -14px rgba(38,54,63,.18);
  --shadow-lift:0 2px 6px rgba(31,35,40,.06),0 18px 36px -16px rgba(38,54,63,.28);
  --g50:#faf9f6;--g100:#f1efea;--g200:#e4e1da;--g300:#cfcbc2;--g400:#9c9890;--g500:#77746d;--g600:#5c5953;
  --ok-t:#eef4ef;--bad-t:#f8ece8;--warn-t:#f7f0e3;--info-t:#e9f0f3;
  color-scheme:light
}
@media (prefers-color-scheme:dark){:root{
  --bg:#121517;--fg:#ece9e2;--surface:#1b2024;--primary:#7fa6b8;--primary-2:#9cbbc9;
  --ok:#7fb08c;--bad:#d9806c;--warn:#d4af6e;--info:#9cbbc9;
  --hero-1:#2b4250;--hero-2:#22313a;--hero-3:#1a252c;
  --glass:rgba(30,36,40,.6);--glass-strong:rgba(30,36,40,.9);--sheet:rgba(24,29,32,.97);
  --glass-border:rgba(255,255,255,.08);--hairline:rgba(255,255,255,.06);
  --shadow-soft:0 1px 2px rgba(0,0,0,.3),0 12px 32px -14px rgba(0,0,0,.6);
  --shadow-lift:0 2px 6px rgba(0,0,0,.35),0 24px 48px -16px rgba(0,0,0,.7);
  --g50:#181c1f;--g100:#22282c;--g200:#2d3439;--g300:#414a50;--g400:#8a9399;--g500:#a3aaaf;--g600:#b9bec1;
  --ok-t:#16291d;--bad-t:#33201b;--warn-t:#30281a;--info-t:#1b2a31;
  color-scheme:dark
}}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.45 "Geist",-apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;-webkit-font-smoothing:antialiased;font-feature-settings:"tnum" 1}
button,input{font:inherit;color:inherit}
svg.i{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;flex:none}
main{max-width:560px;margin:0 auto;padding:max(2.6rem,env(safe-area-inset-top)) 16px calc(env(safe-area-inset-bottom) + 112px)}
.vista{animation:entra .32s cubic-bezier(.2,.8,.2,1)}
@keyframes entra{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.vista,.hoja,.velo,.toast{animation:none!important;transition:none!important}}

.glass{background:var(--glass);backdrop-filter:blur(22px) saturate(170%);-webkit-backdrop-filter:blur(22px) saturate(170%);border:1px solid var(--glass-border);box-shadow:var(--shadow-soft)}
.glass-strong{background:var(--glass-strong);backdrop-filter:blur(28px) saturate(180%);-webkit-backdrop-filter:blur(28px) saturate(180%);border:1px solid var(--glass-border);box-shadow:var(--shadow-lift)}
.brand{background-image:radial-gradient(120% 140% at 100% 0%,rgba(255,255,255,.1) 0%,transparent 45%),linear-gradient(135deg,var(--hero-1) 0%,var(--hero-2) 60%,var(--hero-3) 100%);color:#fff}
.eyebrow{font-size:11px;line-height:1;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--g500)}

.top{display:flex;align-items:center;gap:10px;margin-bottom:14px}
.logo{width:36px;height:36px;border-radius:12px;display:grid;place-items:center;font-weight:800;font-size:11px;letter-spacing:-.02em;box-shadow:var(--shadow-soft);flex:none}
.top .centro{flex:1;min-width:0}
.top h1{font-size:17px;font-weight:700;letter-spacing:-.01em;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.top p{margin:0;font-size:12px;color:var(--g500)}
.redondo{width:38px;height:38px;border-radius:12px;display:grid;place-items:center;border:none;cursor:pointer;color:var(--g600)}

.hero{position:relative;border-radius:22px;padding:16px 18px 18px;box-shadow:var(--shadow-lift);overflow:hidden;margin-bottom:12px}
.hero::after{content:"";position:absolute;top:-64px;right:-40px;width:160px;height:160px;border-radius:50%;background:rgba(255,255,255,.07);filter:blur(24px);pointer-events:none}
.hero .eyebrow{color:rgba(255,255,255,.62)}
.hero .numero{font-size:46px;font-weight:700;letter-spacing:-.03em;line-height:1.05;margin:8px 0 2px}
.hero .numero small{font-size:15px;font-weight:500;letter-spacing:0;color:rgba(255,255,255,.7);margin-left:6px}
.hero .titular{font-size:14px;line-height:1.45;color:rgba(255,255,255,.86);margin:6px 0 12px}
.chips{display:flex;gap:6px;flex-wrap:wrap}
.chip{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:600;padding:5px 10px;border-radius:999px;background:rgba(255,255,255,.12);color:#fff}
.chip.rojo{background:rgba(227,164,147,.28)}.chip.ambar{background:rgba(217,185,122,.26)}.chip.verde{background:rgba(168,198,160,.26)}
.barra{height:6px;border-radius:999px;background:rgba(255,255,255,.14);overflow:hidden;margin-top:14px}
.barra i{display:block;height:100%;border-radius:999px;background:#a8c6a0;transition:width .8s cubic-bezier(.2,.8,.2,1)}
.hero .pie{display:flex;justify-content:space-between;font-size:12px;color:rgba(255,255,255,.7);margin-top:7px}

.seccion{display:flex;justify-content:space-between;align-items:center;margin:22px 4px 9px}
.seccion a,.seccion button{font-size:13px;font-weight:600;color:var(--primary);text-decoration:none;background:none;border:none;cursor:pointer;padding:0}
.tarjeta{border-radius:20px;overflow:hidden}
.vacio{padding:22px 18px;color:var(--g500);font-size:14px;text-align:center}
.vacio b{display:block;font-size:26px;margin-bottom:4px}

.fila{display:flex;align-items:center;gap:12px;padding:12px 14px;border-top:1px solid var(--hairline);cursor:pointer;transition:background .15s,opacity .25s,transform .25s}
.fila:first-child{border-top:none}
.fila:active{background:var(--hairline)}
.fila.sale{opacity:0;transform:translateX(24px)}
.check{width:30px;height:30px;border-radius:50%;border:2px solid var(--g300);flex:none;display:grid;place-items:center;background:none;cursor:pointer;color:transparent;transition:all .18s;position:relative}
.check::after{content:"";position:absolute;inset:-9px}
.check svg{width:15px;height:15px;stroke-width:2.8}
.check.ok{background:var(--ok);border-color:var(--ok);color:#fff;transform:scale(1.08)}
.check.marca{color:var(--g400);border-width:1.5px}
.check.marca svg{width:15px;height:15px;stroke-width:2.2;margin:0}
.ico{width:34px;height:34px;border-radius:11px;display:grid;place-items:center;flex:none}
.ico svg{width:18px;height:18px}
.t-accion{background:var(--bad-t);color:var(--bad)}.t-pago{background:var(--warn-t);color:var(--warn)}.t-responder{background:var(--info-t);color:var(--info)}.t-espera{background:var(--warn-t);color:var(--warn)}
.t-mail{background:var(--info-t);color:var(--primary)}.t-recordatorio{background:var(--ok-t);color:var(--ok)}.t-evento{background:var(--g100);color:var(--g600)}
.cuerpo{flex:1;min-width:0}
.tit{font-weight:600;font-size:14.5px;line-height:1.35;overflow-wrap:anywhere}
.sub{font-size:12px;color:var(--g500);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tag{font-size:11px;font-weight:650;padding:3px 8px;border-radius:8px;flex:none;background:var(--g100);color:var(--g600)}
.tag.vencido,.tag.hoy{background:var(--bad-t);color:var(--bad)}.tag.manana{background:var(--warn-t);color:var(--warn)}.tag.semana{background:var(--info-t);color:var(--primary)}

.agenda .dia{padding:12px 16px 4px;font-size:11px;font-weight:650;letter-spacing:.06em;text-transform:uppercase;color:var(--g500)}
.ev{display:flex;gap:12px;padding:7px 16px 10px;align-items:flex-start}
.ev .hora{width:44px;flex:none;font-weight:650;color:var(--primary);font-size:13px;padding-top:1px}
.ev .linea{width:3px;align-self:stretch;border-radius:3px;background:var(--primary);opacity:.35;flex:none}

.carrusel{display:flex;gap:10px;overflow-x:auto;scrollbar-width:none;padding:2px 2px 6px;margin:0 -16px;padding-left:16px;padding-right:16px;scroll-snap-type:x mandatory}
.carrusel::-webkit-scrollbar{display:none}
.cumple-card{flex:0 0 158px;scroll-snap-align:start;border-radius:20px;padding:14px;position:relative;display:flex;flex-direction:column;min-height:206px}
.cumple-card .emoji{font-size:24px}
.cumple-card .nom{font-weight:650;font-size:14.5px;margin-top:8px;line-height:1.25;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.cumple-card .fuente{font-size:10.5px;font-weight:650;letter-spacing:.05em;text-transform:uppercase;color:var(--g400);margin-top:6px}
.cumple-card.hoy .fuente{color:rgba(255,255,255,.6)}
.cumple-card .cuando{font-size:12px;color:var(--g500);margin-top:2px}
.cumple-card.hoy{background-image:linear-gradient(135deg,var(--hero-1),var(--hero-3));color:#fff}
.cumple-card.hoy .cuando{color:rgba(255,255,255,.75)}
.cumple-card .acc{margin-top:auto;padding-top:12px;display:grid;grid-template-columns:1fr 1fr;gap:6px}
.cumple-card .acc button,.cumple-card .acc a{height:34px;border-radius:11px;border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:5px;font:inherit;font-size:12px;font-weight:650;text-decoration:none;transition:transform .15s}
.cumple-card .acc button:active,.cumple-card .acc a:active{transform:scale(.95)}
.cumple-card .acc svg{width:14px;height:14px;stroke-width:2.2}
.acc .si{background:var(--warn-t);color:var(--warn)}
.acc .no{background:var(--g100);color:var(--g500)}
.acc .wa{grid-column:1/-1;background:var(--ok-t);color:var(--ok)}
.acc .aviso-ok{grid-column:1/-1;display:flex;align-items:center;gap:5px;font-size:12px;font-weight:600;color:var(--warn)}
.acc .aviso-ok svg{width:14px;height:14px}
.cumple-card.hoy .acc .wa{background:rgba(255,255,255,.16);color:#fff}

.html{padding:14px 16px;line-height:1.55;font-size:14px;overflow-wrap:anywhere}
.html b{font-weight:650}

.seg{display:flex;padding:3px;border-radius:14px;margin:4px 0 14px;position:relative}
.seg button{flex:1;border:none;background:none;padding:8px 4px;border-radius:11px;font-size:13px;font-weight:600;color:var(--g500);cursor:pointer;transition:all .2s}
.seg button.on{background:var(--surface);color:var(--fg);box-shadow:0 1px 3px rgba(31,35,40,.1)}

.kpis{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.kpi{border-radius:18px;padding:14px}
.kpi .v{font-size:26px;font-weight:700;letter-spacing:-.02em;margin-top:8px;line-height:1.1}
.kpi .v small{font-size:13px;font-weight:500;color:var(--g500);margin-left:3px}
.kpi .d{font-size:12px;margin-top:4px;color:var(--g500)}
.d .up{color:var(--ok);font-weight:650}.d .down{color:var(--bad);font-weight:650}
.grafico{padding:14px 14px 10px}
.grafico h3{margin:0 0 2px;font-size:14px;font-weight:650}
.grafico p{margin:0 0 10px;font-size:12px;color:var(--g500)}
.leyenda{display:flex;gap:14px;font-size:12px;color:var(--g500);margin-top:6px;flex-wrap:wrap}
.leyenda i{display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:5px;vertical-align:-1px}
svg.chart{width:100%;height:auto;display:block;overflow:visible}
svg.chart text{font-size:10px;fill:var(--g500);font-family:inherit}
.hbar{display:flex;align-items:center;gap:10px;padding:6px 0}
.hbar .n{width:120px;font-size:13px;font-weight:550;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:none}
.hbar .b{flex:1;height:8px;border-radius:999px;background:var(--g100);overflow:hidden}
.hbar .b i{display:block;height:100%;border-radius:999px;background:var(--primary);transition:width .8s cubic-bezier(.2,.8,.2,1)}
.hbar .c{width:36px;text-align:right;font-size:12px;color:var(--g500);flex:none}
.insight{display:flex;gap:10px;padding:12px 14px;border-top:1px solid var(--hairline);font-size:13.5px;line-height:1.45}
.insight:first-child{border-top:none}
.insight .p{width:8px;height:8px;border-radius:50%;margin-top:6px;flex:none;background:var(--g400)}
.insight.bien .p{background:var(--ok)}.insight.ojo .p{background:var(--warn)}

.campo{width:100%;border:1px solid var(--hairline);background:var(--g50);border-radius:14px;padding:12px 14px;outline:none;transition:border .15s}
.campo:focus{border-color:var(--primary-2)}
.buscar{display:flex;align-items:center;gap:8px;border-radius:14px;padding:0 12px;margin-bottom:12px}
.buscar input{border:none;background:none;outline:none;flex:1;padding:11px 0}
.boton{border:none;border-radius:14px;padding:12px 16px;font-weight:650;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px}
.boton.full{width:100%}
.boton.suave{background:var(--g100);color:var(--fg)}
.boton.peligro{background:var(--bad-t);color:var(--bad)}
.boton.ok{background:var(--ok);color:#fff}
.boton:active{transform:scale(.97)}

.dock{position:fixed;left:0;right:0;margin:0 auto;bottom:max(12px,env(safe-area-inset-bottom));width:calc(100% - 24px);max-width:366px;z-index:40;transform:translateZ(0);-webkit-backface-visibility:hidden;backface-visibility:hidden}
.dock .in{border-radius:24px;height:58px;display:flex;align-items:stretch;padding:0 4px}
.dock a{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;text-decoration:none;color:var(--g400);font-size:10px;font-weight:600;position:relative;transition:color .2s}
.dock a svg{width:22px;height:22px;transition:transform .25s}
.dock a.on{color:var(--primary)}
.dock a.on::before{content:"";position:absolute;inset:6px 6px;border-radius:18px;background:var(--primary);opacity:.1}
.dock a.on svg{transform:translateY(-1px) scale(1.06);stroke-width:2.3}
.dock a b{position:absolute;top:7px;left:calc(50% + 5px);min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:var(--bad);color:#fff;font-size:10px;display:grid;place-items:center}
.fab-z{position:relative;width:72px;display:flex;align-items:center;justify-content:center;flex:none}
.fab{margin-top:-24px;width:54px;height:54px;border-radius:18px;border:none;display:grid;place-items:center;cursor:pointer;box-shadow:0 10px 24px -8px rgba(38,54,63,.6),0 0 0 4px var(--bg);transition:transform .2s}
.fab svg{width:26px;height:26px;stroke:#fff;stroke-width:2.5;transition:transform .25s}
.fab:active{transform:scale(.9)}
.fab.abierto svg{transform:rotate(45deg)}

.velo{position:fixed;inset:0;background:rgba(18,21,23,.35);z-index:50;opacity:0;pointer-events:none;transition:opacity .25s}
.velo.on{opacity:1;pointer-events:auto}
.hoja{position:fixed;left:0;right:0;bottom:0;margin:0 auto;max-width:560px;z-index:60;border-radius:26px 26px 0 0;padding:8px 18px calc(env(safe-area-inset-bottom) + 18px);transform:translateY(105%);transition:transform .32s cubic-bezier(.2,.8,.2,1);max-height:88vh;overflow-y:auto;background:var(--sheet);backdrop-filter:blur(30px) saturate(180%);-webkit-backdrop-filter:blur(30px) saturate(180%);border-top:1px solid var(--glass-border);box-shadow:0 -12px 40px -12px rgba(31,35,40,.22)}
.hoja.on{transform:none}
.asa{width:38px;height:5px;border-radius:3px;background:var(--g300);margin:2px auto 14px}
.hoja h2{margin:0 0 4px;font-size:18px;letter-spacing:-.01em}
.hoja .meta{font-size:13px;color:var(--g500);margin-bottom:16px}
.opciones{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:8px 0 14px}
.opciones button{border:1px solid var(--hairline);background:var(--surface);border-radius:14px;padding:12px 6px;font-size:13px;font-weight:600;cursor:pointer}
.chat{display:flex;flex-direction:column;gap:8px;margin:12px 0}
.msj{max-width:88%;padding:10px 13px;border-radius:18px;font-size:14px;line-height:1.45;overflow-wrap:anywhere}
.msj.yo{align-self:flex-end;border-bottom-right-radius:6px}
.msj.bot{align-self:flex-start;background:var(--surface);border:1px solid var(--hairline);border-bottom-left-radius:6px}
.sug{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;margin:4px 0 10px}
.sug button{flex:none;border:1px solid var(--hairline);background:var(--surface);border-radius:999px;padding:7px 12px;font-size:12.5px;cursor:pointer}
.enviar{display:flex;gap:8px}
.enviar .campo{flex:1}
.enviar .boton{width:48px;padding:0}
.enviar .boton svg{stroke:#fff}

/* Cumpleaños: cinta de meses, mazo, filtros */
.hero .prox b{display:block;font-size:30px;font-weight:700;letter-spacing:-.02em;line-height:1.1;margin:8px 0 2px}
.hero .prox span{font-size:14px;color:rgba(255,255,255,.75)}
.hero .chips{margin-top:12px}
.cinta{display:grid;grid-template-columns:repeat(12,1fr);gap:5px;align-items:end;height:70px;margin:14px 0 2px}
.cinta button{border:none;background:none;padding:0;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:5px;height:100%;cursor:pointer;color:rgba(255,255,255,.55)}
.cinta .col{width:100%;display:flex;flex-direction:column-reverse;border-radius:5px;overflow:hidden;background:rgba(255,255,255,.1);transition:transform .2s}
.cinta .col i{display:block;min-height:0}.cinta .imp{background:#d9b97a}.cinta .sin{background:rgba(255,255,255,.32)}
.cinta .m{font-size:10.5px;font-weight:700}
.cinta button.actual .m{color:#fff}
.cinta button.on .col{box-shadow:0 0 0 2px #fff}.cinta button.on .m{color:#fff}
.cinta button:active .col{transform:scaleY(.94)}
.revisar-cta{display:flex;align-items:center;gap:14px;border-radius:20px;padding:14px 14px 14px 16px;margin-bottom:8px;cursor:pointer}
.revisar-cta .pila{position:relative;width:42px;height:50px;flex:none}
.revisar-cta .pila i{position:absolute;inset:0;border-radius:10px;background:var(--surface);border:1px solid var(--hairline);box-shadow:var(--shadow-soft);display:grid;place-items:center;font-style:normal;font-size:20px}
.revisar-cta .pila i:nth-child(1){transform:rotate(-9deg) translateX(-3px)}.revisar-cta .pila i:nth-child(2){transform:rotate(6deg) translateX(3px)}
.revisar-cta .txt{flex:1;min-width:0}.revisar-cta b{display:block;font-size:15px}.revisar-cta small{display:block;font-size:12.5px;color:var(--g500);line-height:1.35;margin-top:2px}
.revisar-cta .ir{background:var(--primary);color:#fff;border-radius:12px;padding:9px 12px;font-weight:650;font-size:13px;flex:none}
.limpiar{display:flex;align-items:center;gap:6px;width:100%;border:none;background:none;color:var(--g500);font-size:12.5px;font-weight:600;padding:4px 6px 12px;cursor:pointer;text-align:left}
.limpiar svg{width:14px;height:14px}
.barra-busca{display:flex;gap:8px;margin-bottom:10px}.barra-busca .buscar{flex:1;margin:0;min-width:0}
.orden{border-radius:14px;padding:0 12px;font-size:12.5px;font-weight:650;display:inline-flex;align-items:center;gap:6px;cursor:pointer;color:var(--fg);flex:none}
.orden svg{width:14px;height:14px;stroke-width:2.2}
.filtros{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;margin:0 -16px 10px;padding:2px 16px}
.filtros::-webkit-scrollbar{display:none}
.filtros button{flex:none;border:1px solid var(--hairline);background:var(--glass);border-radius:999px;padding:7px 12px;font-size:12.5px;font-weight:600;color:var(--g600);cursor:pointer;display:inline-flex;gap:5px;align-items:center;transition:background .15s,color .15s}
.filtros button b{font-weight:700;opacity:.6}
.filtros button.on{background:var(--primary);color:#fff;border-color:transparent}.filtros button.on b{opacity:.85}
.filtros svg{width:14px;height:14px}
.pista{font-size:12px;color:var(--g500);font-weight:550}
.grupo-cab{position:sticky;top:0;z-index:5;display:flex;justify-content:space-between;align-items:baseline;margin:14px -4px 6px;padding:8px 8px 4px;background:linear-gradient(var(--bg) 75%,transparent)}
.grupo-cab b{font-size:15px;letter-spacing:-.01em}.grupo-cab small{color:var(--g500);font-size:12px;font-weight:600}
.tile{width:42px;height:44px;border-radius:12px;flex:none;display:flex;flex-direction:column;align-items:center;justify-content:center;background:var(--info-t);color:var(--primary);line-height:1}
.tile b{font-size:17px;font-weight:700}.tile small{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;margin-top:2px}
.tile.imp{background:var(--warn-t);color:var(--warn)}.tile.off{background:var(--g100);color:var(--g400)}.tile.hoy{background:var(--ok);color:#fff}
.fila.apagada .tit{color:var(--g500)}
.check.marca.on-si{background:var(--warn);color:#fff;border-color:transparent}.check.marca.on-no{background:var(--g500);color:#fff;border-color:transparent}
/* Mazo para revisar */
.revisar{position:fixed;inset:0;z-index:80;background:var(--bg);display:none;flex-direction:column;padding:max(16px,env(safe-area-inset-top)) 18px max(20px,env(safe-area-inset-bottom))}
.revisar.on{display:flex;animation:entra .25s}
.revisar>*{width:100%;max-width:480px;margin-left:auto;margin-right:auto}
.revisar .cab{display:flex;align-items:center;gap:10px}
.revisar .redondo:disabled{opacity:.35}
.revisar .prog{flex:1;height:6px;border-radius:99px;background:var(--g200);overflow:hidden}.revisar .prog i{display:block;height:100%;background:var(--ok);transition:width .3s}
.revisar .cuenta{font-size:12.5px;color:var(--g500);font-weight:650;white-space:nowrap}
.mazo{flex:1;position:relative;margin:18px auto;min-height:300px;max-height:460px}
.mailrow .tag{align-self:flex-start;margin-top:2px}
.carta{position:absolute;inset:0;border-radius:28px;padding:26px 24px 24px;display:flex;flex-direction:column;justify-content:flex-end;touch-action:none;user-select:none;-webkit-user-select:none;box-shadow:var(--shadow-lift);transition:transform .3s cubic-bezier(.2,.8,.2,1),opacity .3s;cursor:grab}
.carta.atras{transform:scale(.94) translateY(16px);opacity:.75;pointer-events:none}
.carta .gran{font-size:64px;line-height:1;margin-bottom:auto;align-self:flex-end}
.seg.compacto button{flex:auto;white-space:nowrap;padding:8px 6px;font-size:12.5px}
.carta h2{font-size:32px;margin:0 0 8px;letter-spacing:-.02em;line-height:1.08}
.carta .fecha{font-size:16px;opacity:.8}
.carta .chips{margin-top:14px}
.carta.atras .chip{background:var(--g100);color:var(--g600)}
.carta .sello{position:absolute;top:24px;padding:6px 12px;border-radius:10px;font-weight:800;font-size:17px;letter-spacing:.08em;border:3px solid;opacity:0}
.carta .sello.si{left:22px;color:#e2c48a;transform:rotate(-10deg)}.carta .sello.no{right:22px;color:#eba996;transform:rotate(10deg)}
.revisar .botones{display:flex;justify-content:center;gap:24px;align-items:center}
.revisar .botones button{border:none;border-radius:50%;display:grid;place-items:center;cursor:pointer;background:var(--surface);box-shadow:var(--shadow-lift);transition:transform .15s}
.revisar .botones button:active{transform:scale(.9)}
.revisar .b-no,.revisar .b-si{width:66px;height:66px}.revisar .b-salto{width:50px;height:50px;color:var(--g500)}
.revisar .b-no{color:var(--bad)}.revisar .b-si{color:var(--warn)}
.revisar .botones svg{width:28px;height:28px;stroke-width:2.3}.revisar .b-salto svg{width:20px;height:20px}
.revisar .ayuda{text-align:center;font-size:12px;color:var(--g500);margin:14px auto 0}
.revisar .fin{flex:1;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;gap:6px}
.revisar .fin .gran{font-size:64px}.revisar .fin h2{margin:0;font-size:26px}.revisar .fin p{color:var(--g500);margin:0 0 18px}
/* Pendientes: deslizar y agenda por día */
.fila.desliza{transition:background .15s}
.fila.sw-der{background:var(--ok-t)!important;box-shadow:inset 4px 0 var(--ok)}.fila.sw-izq{background:var(--warn-t)!important;box-shadow:inset -4px 0 var(--warn)}
.dias{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;margin:0 -16px 12px;padding:2px 16px}
.dias::-webkit-scrollbar{display:none}
.dias button{flex:none;width:52px;border:1px solid var(--hairline);background:var(--glass);border-radius:16px;padding:8px 0 7px;display:flex;flex-direction:column;align-items:center;gap:3px;cursor:pointer;color:var(--g600)}
.dias small{font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:.04em}
.dias b{font-size:18px;line-height:1;height:20px;display:grid;place-items:center}.dias b svg{width:16px;height:16px}
.dias .pts{display:flex;gap:2px;height:5px}.dias .pts i{width:5px;height:5px;border-radius:50%;background:var(--primary)}
.dias button.hoy small{color:var(--bad)}
.dias button.on{background:var(--primary);color:#fff;border-color:transparent}.dias button.on small{color:#fff}.dias button.on .pts i{background:#fff}
/* Chats */
.chatcard .cab .nom{flex:1;min-width:0;display:flex;flex-direction:column}
.chatcard .cab .nom b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.chatcard .cab .nom small{margin:0;font-size:11.5px}
.mini{border:none;background:var(--info-t);border-radius:10px;padding:6px 9px;font-size:12px;font-weight:650;color:var(--primary);cursor:pointer;display:inline-flex;align-items:center;gap:4px;flex:none}
.mini svg{width:14px;height:14px}

/* Lectura, citas, ayuda */
html{touch-action:manipulation;overscroll-behavior-y:none}
body{overscroll-behavior-y:none}
button,a,.fila,.ev,.tema{touch-action:manipulation}
.lectura{display:flex;align-items:center;gap:10px;border-radius:16px;padding:9px 10px 9px 14px;margin:0 0 6px;font-size:13px;color:var(--g600)}
.lectura .t{flex:1;min-width:0}
.lectura .punto{width:9px;height:9px;border-radius:50%;flex:none;background:var(--g300)}
.lectura .punto.verde{background:var(--ok)}.lectura .punto.ambar{background:var(--warn)}
.lectura .punto.girando{background:var(--primary);animation:late 1s infinite alternate}
@keyframes late{from{opacity:.3}to{opacity:1}}
.cita{margin:4px 0 14px}
.cita blockquote{margin:8px 0 0;padding:10px 12px;border-left:3px solid var(--primary);background:var(--info-t);border-radius:4px 12px 12px 4px;font-size:14px;line-height:1.45}
.cita blockquote small{display:block;margin-top:5px;color:var(--g500);font-size:12px}
.cita .nota{font-size:12.5px;color:var(--g500);margin:8px 0 0}
.ev .evok{margin-left:auto;align-self:center}
.ev.sale{opacity:0;transform:translateX(24px);transition:all .25s}
.tema[data-cita]{cursor:pointer}
.tema .vercita{color:var(--primary);font-size:12px;font-weight:600;white-space:nowrap}
.ayuda-card{border-radius:18px;padding:14px 16px;margin-bottom:12px;font-size:13.5px;line-height:1.45}
.ayuda-card b{font-size:14.5px}
.ayuda-card ul{margin:8px 0;padding-left:0;list-style:none;display:grid;gap:5px}
.ayuda-card p{margin:6px 0 8px;color:var(--g600)}
.ayuda-card .lectura{margin-top:10px}
.fab-tip{position:absolute;bottom:calc(100% + 10px);left:50%;transform:translateX(-50%);white-space:nowrap;background:var(--fg);color:var(--bg);font-size:12px;font-weight:650;padding:6px 10px;border-radius:10px;pointer-events:none;transition:opacity .4s}
.fab-tip.fuera{opacity:0}
.fab-tip::after{content:"";position:absolute;top:100%;left:50%;margin-left:-5px;border:5px solid transparent;border-top-color:var(--fg)}

/* Confirmar planes, regalo, búsqueda */
.fila.conf .check.si{color:var(--ok);border-color:var(--ok)}.fila.conf .check.no{color:var(--bad)}
.fila.conf{gap:8px}
.regalo{font-size:13px}
[data-cumple-abrir]{cursor:pointer}
.lista-busq{margin:8px 0 14px;padding:4px 12px}
.lista-busq .ev{padding:8px 0}
.lista-busq .ev .hora{width:62px;font-size:12px}
#resbusq{margin-top:10px}
textarea.campo{resize:vertical;font:inherit}

/* Íconos: una sola escala (14 en botones de texto, 15 en círculos, 18 en
   fichas, 20 en el encabezado, 22 en la barra) y trazo más firme en los chicos. */
.mini svg,.filtros svg,.limpiar svg,.selbar button svg,.cumple-card .acc svg,.acc .aviso-ok svg,.orden svg,.selbox svg{stroke-width:2.2}
.check,.redondo,.ico{line-height:0}
.check svg,.ico svg,.redondo svg{display:block;margin:auto}
/* Nada más ancho que la pantalla: textos largos (links, nombres sin espacios)
   se cortan en vez de correr la página hacia el costado. */
html,body{overflow-x:hidden;max-width:100%}
main{overflow-x:clip}
.tit,.sub,.tema,.cita blockquote,.titular,.nom{overflow-wrap:anywhere}
.seg.compacto button{min-width:0;overflow:hidden;text-overflow:ellipsis}

/* Zonas de toque cómodas (≥ 36 px) sin cambiar cómo se ven. */
.seccion a,.seccion button,button.link{display:inline-block;padding:9px 0;margin:-9px 0}
.cumple-card .nom{padding:6px 0;margin:-6px 0}
.cinta{gap:2px}.cinta button{padding:0 2px}

select.campo{-webkit-appearance:none;appearance:none;background-image:linear-gradient(45deg,transparent 50%,var(--g500) 50%),linear-gradient(135deg,var(--g500) 50%,transparent 50%);background-position:calc(100% - 18px) 50%,calc(100% - 13px) 50%;background-size:5px 5px;background-repeat:no-repeat;padding-right:32px}
/* iPhone: un campo con letra menor a 16 px hace zoom al tocarlo y la pantalla
   queda agrandada y corrida. Todos los campos van a 16 px. */
input,select,textarea,.campo,.buscar input{font-size:16px}
.conf-cumple{display:flex;flex-direction:column;gap:6px;padding:10px 0 2px;border-top:1px solid var(--hairline);margin-top:10px}
.conf-cumple span{font-weight:650}.conf-cumple .opts{display:flex;flex-wrap:wrap;gap:6px}
.mini.neutro{background:var(--g100);color:var(--g600)}
/* Chats: lo vivo primero */
.chatcard.para-vos{box-shadow:inset 3px 0 var(--bad),var(--shadow-soft)}
.chatcard .pv{color:var(--bad);font-weight:650}
.chatcard .cat{font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--g500);margin:10px 0 2px}
.tema{align-items:flex-start}
.tema .tx{flex:1;min-width:0}
.tema .visto{width:26px;height:26px;flex:none;margin-left:6px;opacity:.55}
.tema .visto svg{width:13px;height:13px}
.tema .visto:hover,.tema .visto:active{opacity:1;color:var(--ok);border-color:var(--ok)}
.tema.c-vos .pt{background:var(--bad)}.tema.c-proximo .pt{background:var(--primary)}.tema.c-contexto .pt{background:var(--g400)}.tema.c-menor .pt{background:var(--g300)}.tema.c-menor{color:var(--g500)}
.tema.sale,.chatcard.sale{opacity:0;transform:translateX(24px);transition:all .25s}
.visto-todo{display:inline-flex!important;align-items:center;gap:5px;margin-top:8px!important;font-size:12.5px}
.visto-todo svg{width:13px;height:13px}
.quietos{border-radius:18px;padding:4px 14px;margin-top:12px}
.quietos summary{padding:12px 0;font-weight:650;font-size:13.5px;color:var(--g600);cursor:pointer}
.quietos .fila{padding:10px 0}

.toast{position:fixed;left:50%;bottom:calc(max(12px,env(safe-area-inset-bottom)) + 74px);transform:translate(-50%,16px);opacity:0;z-index:70;border-radius:14px;padding:10px 14px;display:flex;gap:14px;align-items:center;font-size:13.5px;font-weight:550;transition:all .25s;pointer-events:none;background:#1f2328;color:#f3f1ec;box-shadow:var(--shadow-lift);max-width:92vw}
.toast.on{opacity:1;transform:translate(-50%,0);pointer-events:auto}
body.con-sel .toast{bottom:calc(max(12px,env(safe-area-inset-bottom)) + 136px)}
.toast button{border:none;background:none;color:#a8c6a0;font-weight:700;cursor:pointer;padding:0}
@media (prefers-color-scheme:dark){.toast{background:#ece9e2;color:#1f2328}.toast button{color:#4e7d5b}}
.esqueleto{border-radius:20px;background:var(--g100);position:relative;overflow:hidden;margin-bottom:12px}
.esqueleto::after{content:"";position:absolute;inset:0;transform:translateX(-100%);background:linear-gradient(90deg,transparent,rgba(255,255,255,.35),transparent);animation:brillo 1.4s infinite}
@keyframes brillo{to{transform:translateX(100%)}}
.lista a{display:flex;align-items:center;gap:12px;padding:14px 16px;border-top:1px solid var(--hairline);text-decoration:none;color:var(--fg);font-weight:550}
.lista a:first-child{border-top:none}
.lista a span{flex:1}
.lista a small{color:var(--g500);font-weight:500}
.lista svg.cv{width:16px;height:16px;color:var(--g400)}
.herr{display:flex;justify-content:space-between;align-items:center;margin:2px 4px 10px;gap:8px}
button.link{background:none;border:none;color:var(--primary);font:inherit;font-weight:650;font-size:13px;cursor:pointer;padding:4px 0}
.selbox{width:24px;height:24px;border-radius:8px;border:2px solid var(--g300);flex:none;display:grid;place-items:center;color:transparent;transition:all .15s}
.selbox svg{width:14px;height:14px;stroke-width:3}
.selbox.on{background:var(--primary);border-color:var(--primary);color:#fff}
.fila.elegida{background:var(--info-t)}
.selbar{position:fixed;left:0;right:0;margin:0 auto;bottom:calc(max(12px,env(safe-area-inset-bottom)) + 70px);width:calc(100% - 24px);max-width:440px;z-index:45;border-radius:18px;padding:8px;display:none;gap:6px;align-items:center}
.selbar.on{display:flex;animation:entra .25s cubic-bezier(.2,.8,.2,1)}
.selbar .n{flex:1;padding-left:8px;font-weight:650;font-size:13px;white-space:nowrap}
.selbar button{border:none;border-radius:12px;padding:9px 11px;font:inherit;font-weight:650;font-size:12.5px;cursor:pointer;display:flex;align-items:center;gap:4px}
.selbar button svg{width:14px;height:14px}
.selbar .ok{background:var(--ok);color:#fff}.selbar .mal{background:var(--bad-t);color:var(--bad)}.selbar .neu{background:var(--g100);color:var(--fg)}.selbar .est{background:var(--warn-t);color:var(--warn)}
.aviso-card{border-radius:18px;padding:14px 16px;margin-bottom:12px;font-size:13.5px;line-height:1.45}
.aviso-card b{display:block;font-size:14.5px;margin-bottom:4px}
.aviso-card .boton{margin-top:10px;padding:10px 14px;font-size:13px;display:flex;width:fit-content}
.aviso-card .acciones{display:flex;flex-wrap:wrap;gap:8px}.aviso-card .acciones .boton{margin-top:10px}
.chatcard{border-radius:20px;padding:14px 16px;margin-bottom:10px}
.chatcard .cab{display:flex;align-items:center;gap:10px;margin-bottom:8px}
.chatcard .cab .ico{width:32px;height:32px}
.chatcard .cab b{flex:1;min-width:0;font-size:14.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.chatcard .cab small{color:var(--g400);font-size:11.5px;flex:none}
.tema{display:flex;gap:8px;padding:5px 0;font-size:13.5px;line-height:1.45}
.tema .pt{width:6px;height:6px;border-radius:50%;background:var(--g300);margin-top:7px;flex:none}
.tema.r3 .pt{background:var(--bad)}.tema.r2 .pt{background:var(--primary)}
.tema .de{color:var(--g500)}
.chatcard details summary{list-style:none;cursor:pointer;color:var(--primary);font-weight:650;font-size:13px;padding-top:6px}
.chatcard details summary::-webkit-details-marker{display:none}
.mailrow{display:flex;gap:10px;padding:10px 0;border-top:1px solid var(--hairline)}
.mailrow:first-of-type{border-top:none}
.ev{cursor:pointer}
.pie-app{text-align:center;color:var(--g400);font-size:12px;margin-top:22px}
`;

// Íconos (trazos de Lucide, licencia ISC).
const ICONOS = {
  hoy: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
  pendientes: '<path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
  cumples: '<path d="M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8"/><path d="M4 16s.5-1 2-1 2.5 2 4 2 2.5-2 4-2 2.5 2 4 2 2-1 2-1"/><path d="M2 21h20"/><path d="M7 8v3"/><path d="M12 8v3"/><path d="M17 8v3"/><path d="M7 4h.01"/><path d="M12 4h.01"/><path d="M17 4h.01"/>',
  analisis: '<path d="M18 20V10"/><path d="M12 20V4"/><path d="M6 20v-6"/>',
  mas: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  ajustes: '<path d="M4 21v-7"/><path d="M4 10V3"/><path d="M12 21v-9"/><path d="M12 8V3"/><path d="M20 21v-5"/><path d="M20 12V3"/><path d="M2 14h4"/><path d="M10 8h4"/><path d="M18 16h4"/>',
  recargar: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  estrella: '<path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z"/>',
  accion: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
  pago: '<rect width="20" height="14" x="2" y="5" rx="2"/><path d="M2 10h20"/>',
  responder: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  espera: '<path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.17a2 2 0 0 0-.59-1.42L12 12l-4.41 4.41A2 2 0 0 0 7 17.83V22"/><path d="M7 2v4.17a2 2 0 0 0 .59 1.42L12 12l4.41-4.41A2 2 0 0 0 17 6.17V2"/>',
  mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  recordatorio: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  evento: '<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
  enviar: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  buscar: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  derecha: '<path d="m9 18 6-6-6-6"/>',
  chispa: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>',
  telefono: '<rect width="14" height="20" x="5" y="2" rx="2"/><path d="M12 18h.01"/>',
  enlace: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  documento: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  grupos: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  orden: '<path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="m21 8-4-4-4 4"/><path d="M17 4v16"/>',
  saltar: '<path d="m5 4 10 8-10 8z"/><path d="M19 5v14"/>',
  deshacer: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
};

// ── Cliente ─────────────────────────────────────────────────────────────────
// Se escribe como función real (Node la valida al cargar) y se inyecta con
// toString(). Recibe los íconos como parámetro.
function cliente(ICONOS) {
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONOS[n] || ''}</svg>`;
  const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
  const estado = { ev: {}, citas: [], vista: 'hoy', hoy: null, pend: null, cumples: null, analisis: null, dias: 30, filtroP: 'abiertos', filtroC: 'sin', filtroCh: 'todos', chats: null, sel: null, visibles: [], busq: { c: '', p: '', ch: '' }, chat: [], modoAsist: 'nuevo', cOrden: 'fecha', cChip: null, cMes: null, revisar: null, pFuente: 'todas', agDia: null, chOrden: 'importancia', chFiltro: 'vivo' };
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const MES_C = ['E', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
  const MES3 = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const DIAS_C = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const hoyISO = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
  const sumarDiasISO = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

  async function api(ruta, datos) {
    const r = await fetch('/api/' + ruta, datos ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos) } : {});
    if (r.status === 401) { location.href = '/'; throw new Error('sin acceso'); }
    return r.json();
  }

  // ── Toast con deshacer ──
  let tToast;
  function toast(texto, deshacer) {
    const t = $('#toast');
    t.innerHTML = `<span>${esc(texto)}</span>${deshacer ? '<button>Deshacer</button>' : ''}`;
    if (deshacer) t.querySelector('button').onclick = () => { t.classList.remove('on'); deshacer(); };
    t.classList.add('on');
    $('#fabtip')?.classList.add('fuera');
    clearTimeout(tToast);
    tToast = setTimeout(() => t.classList.remove('on'), 4200);
  }

  // ── Número que sube ──
  function animarNumeros(raiz) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    raiz.querySelectorAll('[data-num]').forEach((el) => {
      const fin = Number(el.dataset.num);
      if (!fin) return;
      const t0 = performance.now();
      const paso = (t) => {
        const k = Math.min(1, (t - t0) / 650);
        el.firstChild.nodeValue = String(Math.round(fin * (1 - Math.pow(1 - k, 3))));
        if (k < 1) requestAnimationFrame(paso);
      };
      el.firstChild.nodeValue = '0';
      requestAnimationFrame(paso);
    });
  }
  const num = (n, extra = '') => `<span data-num="${Number(n) || 0}">${Number(n) || 0}</span>${extra}`;

  // ── Hojas (bottom sheets) ──
  function abrirHoja(html) {
    $('#hoja').innerHTML = '<div class="asa"></div>' + html;
    $('#velo').classList.add('on');
    $('#hoja').classList.add('on');
  }
  function cerrarHoja() {
    $('#velo').classList.remove('on');
    $('#hoja').classList.remove('on');
    $('.fab').classList.remove('abierto');
  }

  // ── Piezas ──
  const enSel = (tipo) => estado.sel && estado.sel.tipo === tipo;
  const selbox = (on) => `<span class="selbox${on ? ' on' : ''}">${ic('check')}</span>`;

  function filaPendiente(p) {
    if (enSel('p')) {
      const on = estado.sel.ids.has(p.id);
      return `<div class="fila${on ? ' elegida' : ''}" data-selp="${p.id}">${selbox(on)}
      <div class="cuerpo"><div class="tit">${esc(p.titulo)}</div><div class="sub">${esc(p.origen || '')}</div></div>
      ${p.cuando ? `<span class="tag ${esc(p.nivel)}">${esc(p.cuando)}</span>` : ''}</div>`;
    }
    return `<div class="fila" data-p="${p.id}">
      <button class="check" data-hecho="${p.id}" aria-label="Marcar como hecho">${ic('check')}</button>
      <div class="cuerpo"><div class="tit">${esc(p.titulo)}</div><div class="sub">${esc(p.origen || '')}</div></div>
      ${p.cuando ? `<span class="tag ${esc(p.nivel)}">${esc(p.cuando)}</span>` : `<span class="ico t-${esc(p.tipo)}">${ic(p.tipo)}</span>`}
    </div>`;
  }
  const listaP = (l, vacio) => (l.length ? l.map(filaPendiente).join('') : `<div class="vacio"><b>✨</b>${vacio}</div>`);

  // Qué tan al día está la lectura de los chats.
  function lecturaHTML(l) {
    if (!l) return '';
    const [clase, texto] = l.leyendo ? ['girando', 'Leyendo tus chats…']
      : l.sinLeer ? ['ambar', `${plural(l.sinLeer, 'mensaje nuevo', 'mensajes nuevos')} sin leer${l.hace ? ` · última lectura ${l.hace}` : ''}`]
        : ['verde', `Al día: leí tus chats ${l.hace || 'recién'}`];
    return `<div class="lectura glass"><span class="punto ${clase}"></span><span class="t">${esc(texto)}</span>${l.leyendo ? '' : `<button class="mini" data-analizar>${ic('recargar')} Leer ahora</button>`}</div>`;
  }

  // «De dónde sale»: la cita textual del mensaje (o la fuente) para validar.
  function citaHTML(x) {
    const l = (x && x.cita) || [];
    if (l.length) {
      return `<div class="cita"><span class="eyebrow">De dónde sale</span>${l.map((c) => `<blockquote>«${esc(c.texto)}»<small>${esc(c.de || '')}${c.cuando ? ` · ${esc(c.cuando)}` : ''}</small></blockquote>`).join('')}
        ${x.fecha || x.dia ? '<p class="nota">Si el mensaje dice «mañana» o «el viernes», la fecha se calcula desde el día de ese mensaje, no desde hoy.</p>' : ''}</div>`;
    }
    const FUENTES = { gmail: 'Sale de un mail.', manual: 'Lo anotaste vos.', sin_responder: 'Es un chat donde te escribieron y todavía no contestaste.', esperando: 'Le escribiste vos y todavía no te contestó.', calendario: 'Está en tu calendario (Google o iPhone).', wa: 'Sale de WhatsApp (es de antes de que guardara la cita del mensaje).' };
    const f = FUENTES[x && x.fuente];
    return f ? `<div class="cita"><span class="eyebrow">De dónde sale</span><p class="nota">${f}${x.origen ? ` ${esc(x.origen)}` : ''}</p></div>` : '';
  }

  function agendaHTML(agenda, vacio = 'Nada agendado para los próximos 7 días.') {
    if (!agenda.length) return `<div class="vacio">${vacio}</div>`;
    let html = '';
    let dia = '';
    for (const e of agenda) {
      if (e.dia !== dia) { dia = e.dia; html += `<div class="dia">${esc(e.nivel === 'hoy' ? 'Hoy' : e.nivel === 'manana' ? 'Mañana' : e.diaTexto)}</div>`; }
      if (e.clave) estado.ev[e.clave] = e;
      html += `<div class="ev" data-ev="${esc(e.clave || '')}" data-evt="${esc(e.titulo)}" data-evc="${esc(e.cuando || '')}" data-evo="${esc(e.origen || '')}"><div class="hora">${esc(e.hora || 'Todo')}</div><div class="linea"></div><div class="cuerpo"><div class="tit">${esc(e.titulo)}${e.pid && e.confirmado == null && e.fuente === 'wa' ? ' <span class="tag manana">¿va?</span>' : ''}</div>${e.origen ? `<div class="sub">${esc(e.origen)}${e.cita && e.cita.length ? ' · 💬' : ''}</div>` : ''}</div>${e.clave ? `<button class="check evok" data-evok="${esc(e.clave)}" aria-label="Ya está, sacarlo">${ic('check')}</button>` : ''}</div>`;
    }
    return html;
  }

  const FUENTE = { google: 'Contactos', iphone: 'iPhone', wa: 'WhatsApp', manual: 'Agregado por vos' };
  function cumpleCard(c, botones) {
    const hoy = c.dias === 0;
    const fuente = c.sugerido ? '⭐ En tus chats' : FUENTE[c.fuente] || '';
    const saludar = c.wa ? `<a class="wa" href="${esc(c.wa)}" target="_blank" rel="noopener">${ic('responder')} Saludar</a>` : '';
    return `<div class="cumple-card ${hoy ? 'hoy' : 'glass'}" data-c="${c.id}">
      <div class="emoji">${hoy ? '🎉' : '🎂'}</div>
      <div class="nom" data-cumple-abrir="${c.id}">${esc(c.nombre)}</div>
      <div class="cuando">${esc(hoy ? 'hoy' : c.cuando)}${c.edad ? ` · cumple ${c.edad}` : ''}</div>
      ${fuente ? `<div class="fuente">${esc(fuente)}</div>` : ''}
      <div class="acc">${botones ? `<button class="si" data-marca="si">${ic('estrella')} Avisar</button><button class="no" data-marca="no">${ic('x')} Ocultar</button>` : ''}${saludar || (botones ? '' : `<span class="aviso-ok">${ic('estrella')} Te aviso ese día</span>`)}</div>
    </div>`;
  }

  function filaCumple(c) {
    const sub = [c.dias === 0 ? '¡hoy!' : c.dias === 1 ? 'mañana' : c.dias <= 60 ? `en ${c.dias} días` : c.cuando, c.edad ? `cumple ${c.edad}` : '', c.sugerido ? '⭐ en tus chats' : FUENTE[c.fuente] || ''].filter(Boolean).join(' · ');
    const tile = `<span class="tile ${c.dias === 0 ? 'hoy' : c.interesa === 1 ? 'imp' : c.interesa === 0 ? 'off' : ''}"><b>${c.dia}</b><small>${MES3[c.mes - 1]}</small></span>`;
    if (enSel('c')) {
      const on = estado.sel.ids.has(c.id);
      return `<div class="fila${on ? ' elegida' : ''}" data-selc="${c.id}">${selbox(on)}${tile}<div class="cuerpo"><div class="tit">${esc(c.nombre)}</div><div class="sub">${esc(sub)}</div></div></div>`;
    }
    return `<div class="fila cfila${c.interesa === 0 ? ' apagada' : ''}" data-c="${c.id}" style="cursor:default">${tile}
      <div class="cuerpo" data-cumple-abrir="${c.id}"><div class="tit">${esc(c.nombre)}${c.ideas ? ' <span class="regalo">🎁</span>' : ''}</div><div class="sub">${esc(sub)}</div></div>
      <button class="check marca${c.interesa === 1 ? ' on-si' : ''}" data-marca="si" aria-label="Me importa">${ic('estrella')}</button>
      <button class="check marca${c.interesa === 0 ? ' on-no' : ''}" data-marca="no" aria-label="No me importa">${ic('x')}</button>
    </div>`;
  }

  // ── Gráficos SVG ──
  function barrasDobles(serie, a, b, colA, colB) {
    const W = 320, H = 130, pad = 18;
    const max = Math.max(1, ...serie.map((s) => Math.max(s[a], s[b])));
    const ancho = (W - 8) / serie.length;
    const bw = Math.min(12, ancho / 3);
    let g = '';
    for (let i = 0; i <= 3; i++) {
      const y = 6 + ((H - pad - 6) * i) / 3;
      g += `<line x1="0" x2="${W}" y1="${y}" y2="${y}" stroke="var(--hairline)"/>`;
    }
    serie.forEach((s, i) => {
      const x = 4 + i * ancho + ancho / 2;
      const hA = ((H - pad - 6) * s[a]) / max;
      const hB = ((H - pad - 6) * s[b]) / max;
      g += `<rect x="${x - bw - 1.5}" y="${H - pad - hA}" width="${bw}" height="${Math.max(hA, 1.5)}" rx="3" fill="${colA}" opacity="${s[a] ? 1 : 0.25}"><title>${s[a]}</title></rect>`;
      g += `<rect x="${x + 1.5}" y="${H - pad - hB}" width="${bw}" height="${Math.max(hB, 1.5)}" rx="3" fill="${colB}" opacity="${s[b] ? 1 : 0.25}"><title>${s[b]}</title></rect>`;
      g += `<text x="${x}" y="${H - 4}" text-anchor="middle">${esc(s.etiqueta)}</text>`;
    });
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">${g}</svg>`;
  }

  function area(serie, clave) {
    const W = 320, H = 90, pad = 16;
    const v = serie.map((s) => s[clave]);
    const max = Math.max(1, ...v);
    const m = 16;
    const x = (i) => (v.length === 1 ? W / 2 : m + (i * (W - 2 * m)) / (v.length - 1));
    const y = (n) => 6 + (H - pad - 6) * (1 - n / max);
    const linea = v.map((n, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(n).toFixed(1)}`).join('');
    const rel = `${linea}L${x(v.length - 1)},${H - pad}L${x(0)},${H - pad}Z`;
    const etiquetas = serie.map((s, i) => (serie.length <= 8 || i % Math.ceil(serie.length / 6) === 0 ? `<text x="${x(i)}" y="${H - 2}" text-anchor="middle">${esc(s.etiqueta)}</text>` : '')).join('');
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img"><defs><linearGradient id="ga" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--primary)" stop-opacity=".28"/><stop offset="1" stop-color="var(--primary)" stop-opacity="0"/></linearGradient></defs><path d="${rel}" fill="url(#ga)"/><path d="${linea}" fill="none" stroke="var(--primary)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>${v.map((n, i) => `<circle cx="${x(i)}" cy="${y(n)}" r="${i === v.length - 1 ? 3.5 : 0}" fill="var(--primary)"/>`).join('')}${etiquetas}</svg>`;
  }

  function dona(partes, centro, subCentro) {
    const total = partes.reduce((a, p) => a + p.v, 0);
    const R = 42, C = 2 * Math.PI * R;
    let off = 0;
    const arcos = total
      ? partes.filter((p) => p.v).map((p) => {
        const largo = (p.v / total) * C;
        const s = `<circle cx="60" cy="60" r="${R}" fill="none" stroke="${p.color}" stroke-width="14" stroke-dasharray="${Math.max(largo - 2, 0.5)} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 60 60)" stroke-linecap="butt"/>`;
        off += largo;
        return s;
      }).join('')
      : `<circle cx="60" cy="60" r="${R}" fill="none" stroke="var(--g100)" stroke-width="14"/>`;
    return `<svg viewBox="0 0 120 120" width="120" height="120" role="img">${arcos}<text x="60" y="58" text-anchor="middle" style="font-size:22px;font-weight:700;fill:var(--fg)">${centro}</text><text x="60" y="75" text-anchor="middle" style="font-size:10px;fill:var(--g500)">${esc(subCentro)}</text></svg>`;
  }

  function calor(m) {
    const dias = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
    const orden = [1, 2, 3, 4, 5, 6, 0];
    const max = Math.max(1, ...m.flat());
    const c = 11.5, gap = 1.6;
    let g = '';
    orden.forEach((d, fila) => {
      g += `<text x="0" y="${fila * (c + gap) + c - 2}">${dias[d]}</text>`;
      m[d].forEach((n, h) => {
        const o = n ? 0.12 + 0.88 * (n / max) : 0.05;
        g += `<rect x="${12 + h * (c + gap)}" y="${fila * (c + gap)}" width="${c}" height="${c}" rx="3" fill="var(--primary)" opacity="${o.toFixed(2)}"><title>${n}</title></rect>`;
      });
    });
    [0, 6, 12, 18, 23].forEach((h) => { g += `<text x="${12 + h * (c + gap) + c / 2}" y="${7 * (c + gap) + 9}" text-anchor="middle">${h}h</text>`; });
    return `<svg class="chart" viewBox="0 0 ${12 + 24 * (c + gap)} ${7 * (c + gap) + 12}" role="img">${g}</svg>`;
  }

  function barrasMes(porMes) {
    const W = 320, H = 100, pad = 16;
    const meses = ['E', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
    const max = Math.max(1, ...porMes.map((m) => m.importan + m.sinMarcar));
    const ancho = W / 12;
    const mesActual = new Date().getMonth();
    let g = '';
    porMes.forEach((m, i) => {
      const x = i * ancho + ancho * 0.22;
      const w = ancho * 0.56;
      const hI = ((H - pad - 4) * m.importan) / max;
      const hS = ((H - pad - 4) * m.sinMarcar) / max;
      g += `<rect x="${x}" y="${H - pad - hI - hS}" width="${w}" height="${Math.max(hS, 0)}" rx="3" fill="var(--g300)"/>`;
      g += `<rect x="${x}" y="${H - pad - hI}" width="${w}" height="${Math.max(hI, 1.5)}" rx="3" fill="var(--warn)" opacity="${m.importan ? 1 : 0.25}"/>`;
      g += `<text x="${x + w / 2}" y="${H - 3}" text-anchor="middle" style="${i === mesActual ? 'fill:var(--fg);font-weight:700' : ''}">${meses[i]}</text>`;
    });
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">${g}</svg>`;
  }

  const delta = (act, prev) => {
    if (!prev && !act) return '';
    const d = act - prev;
    return d === 0 ? 'igual que antes' : `<span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d)}</span> vs. período anterior`;
  };

  const esqueleto = () => '<div class="esqueleto" style="height:170px"></div><div class="esqueleto" style="height:64px"></div><div class="esqueleto" style="height:64px"></div><div class="esqueleto" style="height:120px"></div>';

  // ── Vistas ──
  const vistas = {
    hoy() {
      const d = estado.hoy;
      if (!d) return esqueleto();
      const vencidos = d.pendientes.filter((p) => p.nivel === 'vencido').length;
      const hoyN = d.pendientes.filter((p) => p.nivel === 'hoy').length;
      const eventosHoy = d.agenda.filter((e) => e.nivel === 'hoy').length;
      const s = d.semana || { cerrados: 0, creados: 0 };
      const meta = Math.max(s.cerrados + d.pendientes.length, 1);
      const pct = Math.round((s.cerrados / meta) * 100);
      const cumples = [...d.cumples.importan, ...d.cumples.sinMarcar];
      // Si hoy cumple alguien que te importa, va primero: es lo único que no se puede dejar para mañana.
      const cumpleHoy = d.cumples.importan.some((c) => c.dias === 0);
      const seccionCumples = cumples.length ? `<div class="seccion"><span class="eyebrow">${cumpleHoy ? 'Hoy cumple' : 'Cumpleaños'}</span>${d.cumples.totalSinMarcar ? `<a href="#cumples" data-ir-revisar>Revisar ${d.cumples.totalSinMarcar} →</a>` : '<a href="#cumples">Ver todos</a>'}</div>
      <div class="carrusel">${d.cumples.importan.map((c) => cumpleCard(c, false)).join('')}${d.cumples.sinMarcar.map((c) => cumpleCard(c, true)).join('')}</div>` : '';
      return `
      <section class="hero brand">
        <div class="eyebrow">Para resolver</div>
        <div class="numero">${num(d.pendientes.length)}<small>${d.pendientes.length === 1 ? 'pendiente' : 'pendientes'}</small></div>
        ${d.titular ? `<p class="titular">${esc(d.titular)}</p>` : ''}
        <div class="chips">
          ${vencidos ? `<span class="chip rojo">${plural(vencidos, 'vencido', 'vencidos')}</span>` : ''}
          ${hoyN ? `<span class="chip ambar">${hoyN} para hoy</span>` : ''}
          ${eventosHoy ? `<span class="chip">${plural(eventosHoy, 'evento hoy', 'eventos hoy')}</span>` : ''}
          ${d.cumples.importan.filter((c) => c.dias === 0).map((c) => `<span class="chip verde">🎂 ${esc(c.nombre)}</span>`).join('')}
          ${!vencidos && !hoyN && !eventosHoy ? `<span class="chip verde">${d.pendientes.length ? 'Nada urgente hoy' : 'Nada para resolver'}</span>` : ''}
        </div>
        <div class="barra"><i style="width:${pct}%"></i></div>
        <div class="pie"><span>Esta semana cerraste ${s.cerrados}</span><span>${pct}%</span></div>
      </section>

      ${lecturaHTML(d.lectura)}
      ${cumpleHoy ? seccionCumples : ''}
      ${(d.porConfirmar || []).length ? `<div class="seccion"><span class="eyebrow">Planes que vi en tus chats</span><span class="pista">¿Van?</span></div>
      <div class="tarjeta glass">${d.porConfirmar.map((e) => { if (e.clave) estado.ev[e.clave] = e; return `<div class="fila conf" data-ev="${esc(e.clave)}" data-evt="${esc(e.titulo)}" data-evc="${esc(e.cuando || '')}" data-evo="${esc(e.origen || '')}"><div class="cuerpo"><div class="tit">${esc(e.titulo)}</div><div class="sub">${esc(e.cuando || e.diaTexto)} · ${esc(e.origen || '')}</div></div><button class="check no" data-noconf="${e.pid}" aria-label="No es para mí">${ic('x')}</button><button class="check si" data-confirmar="${e.pid}" aria-label="Sí, va">${ic('check')}</button></div>`; }).join('')}</div>` : ''}
      <div class="seccion"><span class="eyebrow">Lo más urgente</span><a href="#pendientes">Ver todo</a></div>
      <div class="tarjeta glass">${listaP(d.pendientes.slice(0, 6), 'Nada pendiente. Disfrutá el día.')}</div>

      <div class="seccion"><span class="eyebrow">Próximos 7 días</span></div>
      <div class="tarjeta glass agenda">${agendaHTML(d.agenda)}</div>

      ${cumpleHoy ? '' : seccionCumples}

      ${(d.recurrentes || []).length ? `<div class="seccion"><span class="eyebrow">Suele vencer</span></div>
      <div class="tarjeta glass">${d.recurrentes.map((r) => `<div class="fila" style="cursor:default"><span class="ico t-pago">${ic('pago')}</span><div class="cuerpo"><div class="tit">${esc(r.nombre)}</div><div class="sub">Suele vencer el ${r.dia} (${esc(r.cuando)}) y este mes todavía no llegó</div></div><button class="mini" data-anotar="${esc(`Pagar ${r.nombre} el ${r.dia}`)}">${ic('mas')} Anotar</button></div>`).join('')}</div>` : ''}
      ${(d.enfriando || []).length ? `<div class="seccion"><span class="eyebrow">Hace rato que no hablás con</span></div>
      <div class="tarjeta glass">${d.enfriando.filter((f) => !leerLocal('frio:' + f.id)).map((f) => `<div class="fila" style="cursor:default"><span class="ico t-responder">${ic('responder')}</span><div class="cuerpo"><div class="tit">${esc(f.nombre)}</div><div class="sub">Último mensaje ${esc(f.hace)}</div></div>${f.wa ? `<a class="mini" href="${esc(f.wa)}" target="_blank" rel="noopener">Escribir</a>` : ''}<button class="check" data-frio="${esc(f.id)}" aria-label="No mostrar">${ic('x')}</button></div>`).join('') || '<div class="vacio">Listo por ahora.</div>'}</div>` : ''}
      <div class="seccion"><span class="eyebrow">De qué se habló</span><a href="#chats">Ver chats y mails</a></div>
      ${d.grupos ? `<div class="tarjeta glass html">${d.grupos.replace(/\n/g, '<br>')}</div>` : '<div class="tarjeta glass"><div class="vacio">El resumen de tus grupos aparece después del próximo resumen automático. Mientras, mirá la pestaña Chats.</div></div>'}
      ${d.intereses ? `<div class="seccion"><span class="eyebrow">Tus intereses</span></div><div class="tarjeta glass html">${d.intereses.replace(/\n/g, '<br>')}</div>` : ''}
      <p class="pie-app">${d.ultimo ? `Último resumen ${esc(d.ultimo.hace)} · ` : ''}WhatsApp ${esc(d.whatsapp)}</p>`;
    },

    pendientes() {
      const d = estado.pend;
      if (!d) return esqueleto();
      const resolver = d.abiertos.filter((p) => p.tipo !== 'evento');
      const agenda = d.agenda || [];
      const f = estado.filtroP;
      let html = `<div class="seg glass"><button data-filtrop="abiertos" class="${f === 'abiertos' ? 'on' : ''}">Abiertos · ${resolver.length}</button><button data-filtrop="agenda" class="${f === 'agenda' ? 'on' : ''}">Agenda · ${agenda.length}</button><button data-filtrop="cerrados" class="${f === 'cerrados' ? 'on' : ''}">Cerrados</button></div>`;
      if (f === 'abiertos') {
        const FUENTES = [['todas', 'Todo'], ['wa', 'WhatsApp'], ['sin_responder', 'Sin responder'], ['esperando', 'Te deben respuesta'], ['gmail', 'Mail'], ['manual', 'Tuyos']];
        const cnt = (k) => (k === 'todas' ? resolver.length : resolver.filter((p) => p.fuente === k).length);
        if (FUENTES.filter(([k]) => k !== 'todas' && cnt(k)).length > 1) html += `<div class="filtros">${FUENTES.filter(([k]) => k === 'todas' || cnt(k)).map(([k, t]) => `<button data-pfuente="${k}" class="${estado.pFuente === k ? 'on' : ''}">${t} <b>${cnt(k)}</b></button>`).join('')}</div>`;
        if (resolver.length > 6) html += `<label class="buscar glass">${ic('buscar')}<input data-buscar="p" placeholder="Buscar en pendientes" value="${esc(estado.busq.p)}"></label>`;
        const q = norm(estado.busq.p);
        const lista = resolver.filter((p) => estado.pFuente === 'todas' || p.fuente === estado.pFuente).filter((p) => !q || norm(p.titulo + ' ' + p.origen).includes(q));
        estado.visiblesP = lista.map((p) => p.id);
        if (resolver.length > 1) html += `<div class="herr"><span class="pista">${enSel('p') ? 'Tocá para elegir' : '← posponer · deslizá · hecho →'}</span><button class="link" data-sel="p">${enSel('p') ? 'Listo' : 'Seleccionar varios'}</button></div>`;
        if (!resolver.length || !leerLocal('ayudaPend')) html += ayudaPendientes(!resolver.length);
        else if (!lista.length) html += '<div class="tarjeta glass"><div class="vacio">Nada con ese filtro.</div></div>';
        const grupos = [['vencido', 'Vencidos'], ['hoy', 'Hoy'], ['manana', 'Mañana'], ['semana', 'Esta semana'], ['despues', 'Más adelante'], ['sin', 'Sin fecha']];
        for (const [nivel, titulo] of grupos) {
          const l = lista.filter((p) => p.nivel === nivel);
          if (l.length) html += `<div class="grupo-cab"><b>${titulo}</b><small>${l.length}</small></div><div class="tarjeta glass">${listaP(l, '')}</div>`;
        }
      } else if (f === 'agenda') {
        const hoy = hoyISO();
        const dias = Array.from({ length: 14 }, (_, i) => sumarDiasISO(hoy, i));
        const porDia = (iso) => agenda.filter((e) => e.dia === iso).length;
        html += `<div class="dias"><button data-agdia="" class="${!estado.agDia ? 'on' : ''}"><small>Todo</small><b>${ic('evento')}</b><span class="pts"></span></button>${dias.map((iso, i) => {
          const n = porDia(iso);
          const dt = new Date(iso + 'T12:00:00Z');
          return `<button data-agdia="${iso}" class="${estado.agDia === iso ? 'on' : ''}${i === 0 ? ' hoy' : ''}"><small>${i === 0 ? 'hoy' : DIAS_C[dt.getUTCDay()]}</small><b>${dt.getUTCDate()}</b><span class="pts">${'<i></i>'.repeat(Math.min(n, 3))}</span></button>`;
        }).join('')}</div>`;
        const l = estado.agDia ? agenda.filter((e) => e.dia === estado.agDia) : agenda;
        html += `<div class="tarjeta glass agenda">${agendaHTML(l, estado.agDia ? 'Nada agendado ese día.' : 'Nada agendado para los próximos 30 días.')}</div><p class="pista" style="text-align:center;margin-top:10px">Tocá un evento para sacarlo si ya está resuelto.</p>`;
      } else {
        html += `<div class="tarjeta glass">${d.cerrados.length ? d.cerrados.map((p) => `<div class="fila" style="cursor:default"><span class="ico ${p.estado === 'hecho' ? 't-recordatorio' : 't-evento'}">${ic(p.estado === 'hecho' ? 'check' : 'x')}</span><div class="cuerpo"><div class="tit" style="color:var(--g500);text-decoration:line-through">${esc(p.titulo)}</div><div class="sub">${esc({ hecho: 'Hecho', descartado: 'Descartado', vencido: 'Venció solo', pasado: 'Ya pasó' }[p.estado] || p.estado)}</div></div><button class="check" data-reabrir="${p.id}" aria-label="Reabrir">${ic('deshacer')}</button></div>`).join('') : '<div class="vacio">Todavía no cerraste nada en estos días.</div>'}</div>`;
      }
      return html;
    },

    cumples() {
      const d = estado.cumples;
      if (!d) return esqueleto();
      const todos = d.cumples;
      const est = { sin: (c) => c.interesa === null, si: (c) => c.interesa === 1, no: (c) => c.interesa === 0, todos: () => true };
      const n = (k) => todos.filter(est[k]).length;
      const mesHoy = Number(hoyISO().slice(5, 7));
      const imp = todos.filter((c) => c.interesa === 1).sort((a, b) => a.dias - b.dias);
      const prox = imp[0];
      const total = todos.length || 1;
      const pct = Math.round(((total - n('sin')) / total) * 100);
      // Cinta de 12 meses desde el actual: alto = cantidad, dorado = te importan.
      const porMes = Array.from({ length: 12 }, (_, i) => {
        const m = ((mesHoy - 1 + i) % 12) + 1;
        const l = todos.filter((c) => c.mes === m && c.interesa !== 0);
        return { m, imp: l.filter((c) => c.interesa === 1).length, sin: l.filter((c) => c.interesa === null).length };
      });
      const max = Math.max(1, ...porMes.map((x) => x.imp + x.sin));
      const cinta = `<div class="cinta">${porMes.map((x) => `<button data-mes="${x.m}" class="${estado.cMes === x.m ? 'on' : ''}${x.m === mesHoy ? ' actual' : ''}" aria-label="${MESES[x.m - 1]}: ${x.imp} te importan, ${x.sin} sin marcar"><span class="col" style="height:${Math.max(4, Math.round(((x.imp + x.sin) / max) * 46))}px"><i class="imp" style="flex:${x.imp}"></i><i class="sin" style="flex:${x.sin}"></i></span><span class="m">${MES_C[x.m - 1]}</span></button>`).join('')}</div>`;
      const hero = `<section class="hero brand">
        <div class="eyebrow">${prox ? 'Próximo que te importa' : 'Tus cumpleaños'}</div>
        ${prox ? `<div class="prox"><b>${esc(prox.nombre)}</b><span>${prox.dias === 0 ? '¡es hoy!' : prox.dias === 1 ? 'mañana' : `${esc(prox.cuando)} · en ${prox.dias} días`}</span></div>` : `<div class="numero">${num(0)}<small>marcados para avisarte</small></div>`}
        <div class="chips"><span class="chip ambar">⭐ ${n('si')} te importan</span><span class="chip">${n('sin')} sin marcar</span>${imp.filter((c) => c.dias <= 30).length ? `<span class="chip verde">${imp.filter((c) => c.dias <= 30).length} en 30 días</span>` : ''}</div>
        ${cinta}
        <div class="pie"><span>${estado.cMes ? `${MESES[estado.cMes - 1]} · tocá de nuevo para ver todo` : 'Tocá un mes para filtrar'}</span><span>${pct}% revisado</span></div>
      </section>`;
      const sug = todos.filter((c) => c.interesa === null && c.sugerido).length;
      // Solo los que ocultó la limpieza automática y después aparecieron en tus
      // chats; los que ocultaste vos (o ya revisaste) no se vuelven a ofrecer.
      const idsOcultosEnChats = todos.filter((c) => c.interesa === 0 && c.sugerido && c.autoOculto).map((c) => c.id);
      const ocultosEnChats = idsOcultosEnChats.length;
      const sobran = todos.filter((c) => c.interesa === null && !c.sugerido).length;
      const cta = n('sin') ? `<div class="revisar-cta glass" data-revisar><div class="pila"><i></i><i></i><i>🎂</i></div><div class="txt"><b>Revisar de a uno</b><small>${sug ? `Primero los ${sug} que están en tus chats. ` : ''}Deslizá → avisar, ← ocultar. ${n('sin')} en la pila.</small></div><span class="ir">Empezar</span></div>` : '';
      const limpiar = n('sin') > 15 && sobran > 10 ? `<button class="limpiar" data-triage="${sobran}">${ic('x')} O de un saque: ocultar los ${sobran} que no están en tus chats</button>` : '';
      const seg = `<div class="seg glass compacto"><button data-filtroc="sin" class="${estado.filtroC === 'sin' ? 'on' : ''}">Sin marcar ${n('sin')}</button><button data-filtroc="si" class="${estado.filtroC === 'si' ? 'on' : ''}">⭐ ${n('si')}</button><button data-filtroc="no" class="${estado.filtroC === 'no' ? 'on' : ''}">Ocultos ${n('no')}</button><button data-filtroc="todos" class="${estado.filtroC === 'todos' ? 'on' : ''}">Todos</button></div>`;
      const CHIPS = [
        ['chats', '⭐ En tus chats', (c) => c.sugerido],
        ['30', 'Próximos 30 días', (c) => c.dias <= 30],
        ['edad', 'Sabés la edad', (c) => c.edad],
        ['google', 'Contactos', (c) => c.fuente === 'google'],
        ['iphone', 'iPhone', (c) => c.fuente === 'iphone'],
        ['wa', 'Vistos en WhatsApp', (c) => c.fuente === 'wa'],
        ['manual', 'Agregados por vos', (c) => c.fuente === 'manual'],
      ];
      const base = todos.filter(est[estado.filtroC]).filter((c) => !estado.cMes || c.mes === estado.cMes);
      const chips = `<div class="filtros">${CHIPS.map(([k, t, fn]) => [k, t, base.filter(fn).length]).filter((x) => x[2] || estado.cChip === x[0]).map(([k, t, cn]) => `<button data-cchip="${k}" class="${estado.cChip === k ? 'on' : ''}">${t} <b>${cn}</b></button>`).join('')}</div>`;
      const q = norm(estado.busq.c);
      const chip = CHIPS.find((x) => x[0] === estado.cChip);
      let lista = base.filter((c) => !chip || chip[2](c)).filter((c) => !q || norm(c.nombre).includes(q));
      lista = estado.cOrden === 'az' ? [...lista].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')) : [...lista].sort((a, b) => a.dias - b.dias);
      const visibles = lista.slice(0, 400);
      estado.visibles = visibles.map((c) => c.id);
      const grupos = [];
      for (const c of visibles) {
        const k = estado.cOrden === 'az' ? (norm(c.nombre)[0] || '#').toUpperCase() : `${c.mes}${c.mes === mesHoy && c.dias > 31 ? '+' : ''}`;
        if (!grupos.length || grupos.at(-1).k !== k) grupos.push({ k, l: [] });
        grupos.at(-1).l.push(c);
      }
      const titulo = (g) => (estado.cOrden === 'az' ? g.k : `${MESES[Number(g.k.replace('+', '')) - 1]}${g.k.endsWith('+') ? ' del año que viene' : ''}`);
      const cuerpo = grupos.length
        ? grupos.map((g) => { const s = g.l.filter((c) => c.interesa === 1).length; return `<div class="grupo-cab"><b>${esc(titulo(g))}</b><small>${g.l.length}${s ? ` · ⭐ ${s}` : ''}</small></div><div class="tarjeta glass">${g.l.map(filaCumple).join('')}</div>`; }).join('')
        : '<div class="tarjeta glass"><div class="vacio">Nada con ese filtro.</div></div>';
      const recuperar = ocultosEnChats ? `<div class="aviso-card glass"><b>⭐ ${plural(ocultosEnChats, 'cumpleaños que ocultaste aparece', 'cumpleaños que ocultaste aparecen')} en tus chats</b>Los ocultó la limpieza automática, no vos. Revisalos de a uno o dejalos como están; no te lo vuelvo a preguntar.<div class="acciones"><button class="boton suave" data-revisar-ocultos>${ic('cumples')} Revisarlos</button><button class="boton suave" data-dejar-ocultos="${idsOcultosEnChats.join(',')}">Dejarlos ocultos</button></div></div>` : '';
      const confl = d.conflictos || [];
      const conflictos = confl.length ? `<div class="aviso-card glass"><b>🔎 ${plural(confl.length, 'persona aparece', 'personas aparecen')} con fechas distintas</b>Elegí la fecha correcta y unifico el resto. Si una viene de Contactos o del iPhone, suele ser la buena.
        ${confl.map((c) => `<div class="conf-cumple"><span>${esc(c.nombre)}</span><div class="opts">${c.opciones.map((o) => `<button class="mini" data-elegir="${o.id}" data-otros="${c.ids.join(',')}">${o.dia}/${o.mes} · ${esc(FUENTE[o.fuente] || o.fuente)}</button>`).join('')}<button class="mini neutro" data-distintos="${c.ids.join(',')}">Son personas distintas</button></div></div>`).join('')}</div>` : '';
      return `${hero}${conflictos}${recuperar}${estado.filtroC === 'sin' ? cta + limpiar : ''}${seg}
      <div class="barra-busca"><label class="buscar glass">${ic('buscar')}<input data-buscar="c" placeholder="Buscar por nombre" value="${esc(estado.busq.c)}"></label><button class="orden glass" data-orden>${ic('orden')}${estado.cOrden === 'az' ? 'A–Z' : 'Fecha'}</button></div>
      ${chips}
      <div class="herr"><span class="pista">${plural(lista.length, 'cumpleaños', 'cumpleaños')}${lista.length > 400 ? ' (muestro 400)' : ''}</span>${lista.length > 1 ? `<button class="link" data-sel="c">${enSel('c') ? 'Listo' : 'Seleccionar varios'}</button>` : ''}</div>
      ${cuerpo}
      <button class="boton suave full" style="margin-top:14px" data-nuevo-cumple>${ic('mas')} Agregar un cumpleaños</button>`;
    },

    chats() {
      const d = estado.chats;
      if (!d) return esqueleto();
      const f = estado.filtroCh;
      const q = norm(estado.busq.ch);
      const R = d.resumen || { paraVos: 0, proximos: 0, sinNovedades: 0 };
      const chatsTipo = (d.chats || []).filter((c) => f === 'todos' || (f === 'grupo' ? c.tipo !== 'persona' : f === 'persona' ? c.tipo === 'persona' : false));
      const n = (t) => (t === 'mail' ? d.mails.length : (d.chats || []).filter((c) => (t === 'grupo' ? c.tipo !== 'persona' : c.tipo === 'persona')).length);
      const seg = `<div class="seg glass compacto"><button data-filtroch="todos" class="${f === 'todos' ? 'on' : ''}">Todo</button><button data-filtroch="grupo" class="${f === 'grupo' ? 'on' : ''}">Grupos ${n('grupo')}</button><button data-filtroch="persona" class="${f === 'persona' ? 'on' : ''}">Personas ${n('persona')}</button><button data-filtroch="mail" class="${f === 'mail' ? 'on' : ''}">Mails ${n('mail')}</button></div>`;
      const CLASE = { accion: ['Acción', 'hoy'], vencimiento: ['Vence', 'manana'], evento: ['Evento', 'semana'], info: ['Info', ''], pendiente: ['Sin leer', ''] };
      const filaMail = (m) => `<div class="mailrow"><div class="cuerpo"><div class="tit" style="font-size:13.5px">${esc(m.resumen || m.asunto)}</div><div class="sub">${esc(m.de)} · ${esc(m.hace)}</div></div>${CLASE[m.clase] ? `<span class="tag ${CLASE[m.clase][1]}">${CLASE[m.clase][0]}</span>` : ''}</div>`;
      const mailsF = d.mails.filter((m) => !q || norm(`${m.resumen} ${m.asunto} ${m.de}`).includes(q));
      const otrosF = (d.mailsOtros || []).filter((m) => !q || norm(`${m.resumen} ${m.asunto} ${m.de}`).includes(q));
      const mails = mailsF.length || otrosF.length ? `<div class="chatcard glass"><div class="cab"><span class="ico t-mail">${ic('mail')}</span><div class="nom"><b>Gmail</b><small>${mailsF.length ? plural(mailsF.length, 'mail para atender', 'mails para atender') : 'Nada para atender'} · últimos 3 días</small></div></div>
        ${mailsF.map(filaMail).join('')}${otrosF.length ? `<details><summary>Otros ${plural(otrosF.length, 'mail', 'mails')} (informativos)</summary>${otrosF.map(filaMail).join('')}</details>` : ''}</div>` : '';
      // Filtro por lo que importa: lo vivo (sin charla), para vos, con fecha o todo.
      const fc = estado.chFiltro || 'vivo';
      const filtros = f === 'mail' ? '' : `<div class="filtros"><button data-chfiltro="vivo" class="${fc === 'vivo' ? 'on' : ''}">Lo importante</button><button data-chfiltro="vos" class="${fc === 'vos' ? 'on' : ''}">Para vos <b>${R.paraVos}</b></button><button data-chfiltro="proximo" class="${fc === 'proximo' ? 'on' : ''}">Con fecha <b>${R.proximos}</b></button><button data-chfiltro="todo" class="${fc === 'todo' ? 'on' : ''}">Todo, con charla</button></div>`;
      const busca = `<label class="buscar glass">${ic('buscar')}<input data-buscar="ch" placeholder="Buscar un chat o un tema" value="${esc(estado.busq.ch)}"></label>`;
      const ETQ = { vos: 'Para vos', proximo: 'Próximo', contexto: 'Contexto', menor: 'Charla' };
      const tema = (c, t) => `<div class="tema c-${t.cat}"${t.cita && t.cita.length ? ` data-cita="${estado.citas.push(t) - 1}"` : ''}><span class="pt"></span><span class="tx">${t.cuando ? `<span class="tag ${t.cat === 'vos' ? 'hoy' : 'semana'}" style="margin-right:6px">${esc(t.cuando)}</span>` : ''}${esc(t.texto)}${t.de ? ` <span class="de">— ${esc(t.de)}</span>` : ''}${t.cita && t.cita.length ? ' <span class="vercita">ver mensaje</span>' : ''}</span>${c.tipo === 'catalogo' ? '' : `<button class="check visto" data-cerrar-tema="${esc(t.id)}" data-chat="${esc(c.id)}" aria-label="Ya está">${ic('check')}</button>`}</div>`;
      estado.citas = [];
      const card = (c) => {
        const nombreCoincide = q && norm(c.nombre).includes(q);
        const temas = c.temas.filter((t) => (fc === 'todo' || t.cat !== 'menor') && (fc !== 'vos' || t.cat === 'vos') && (fc !== 'proximo' || t.cat === 'proximo'))
          .filter((t) => !q || nombreCoincide || norm(t.texto + ' ' + (t.de || '')).includes(q));
        if (!temas.length) return '';
        const icono = c.tipo === 'persona' ? 'responder' : c.tipo === 'catalogo' ? 'pago' : 'grupos';
        let ultimaCat = '';
        const cuerpo = temas.slice(0, 6).map((t) => { const cab = t.cat !== ultimaCat && temas.some((x) => x.cat !== t.cat) ? `<div class="cat">${ETQ[t.cat]}</div>` : ''; ultimaCat = t.cat; return cab + tema(c, t); }).join('');
        const resto = temas.slice(6);
        return `<div class="chatcard glass${c.vos ? ' para-vos' : ''}"><div class="cab"><span class="ico ${c.tipo === 'persona' ? 't-responder' : c.tipo === 'catalogo' ? 't-pago' : 't-mail'}">${ic(icono)}</span><div class="nom"><b>${esc(c.nombre)}</b><small>${c.vos ? `<span class="pv">${plural(c.vos, 'cosa para vos', 'cosas para vos')}</span> · ` : ''}${esc(c.hace)}</small></div><button class="mini" data-preguntar="${esc(c.nombre)}">${ic('chispa')} Preguntar</button></div>
          ${cuerpo}${resto.length ? `<details><summary>Ver ${resto.length} más</summary>${resto.map((t) => tema(c, t)).join('')}</details>` : ''}
          <button class="link visto-todo" data-cerrar-chat="${esc(c.id)}">${ic('check')} Ya vi todo de este chat</button></div>`;
      };
      let html = seg + (f !== 'mail' ? busca + filtros : busca);
      if (f === 'mail' || f === 'todos') html += mails;
      if (f !== 'mail') {
        let lista = chatsTipo;
        if (estado.chOrden === 'recientes') lista = [...lista].sort((a, b) => b.ts - a.ts);
        const cards = lista.map(card).join('');
        html += cards || (d.chats.length || (d.quietos || []).length ? `<div class="tarjeta glass"><div class="vacio"><b>✨</b>${fc === 'vos' ? 'Nada pendiente para vos en tus chats.' : fc === 'proximo' ? 'No hay planes con fecha por delante.' : 'Nada con ese filtro.'}</div></div>` : '');
        const quietos = (d.quietos || []).filter((c) => f === 'todos' || (f === 'grupo' ? c.tipo !== 'persona' : c.tipo === 'persona')).filter((c) => !q || norm(c.nombre).includes(q));
        if (quietos.length) html += `<details class="quietos glass"><summary>Sin novedades importantes · ${quietos.length}</summary>${quietos.map((c) => `<div class="fila" style="cursor:default"><span class="ico t-mail">${ic(c.tipo === 'persona' ? 'responder' : 'grupos')}</span><div class="cuerpo"><div class="tit">${esc(c.nombre)}</div><div class="sub">${c.menores ? `${plural(c.menores, 'charla', 'charlas')} sin nada para vos · ` : ''}${esc(c.hace)}</div></div><button class="mini" data-preguntar="${esc(c.nombre)}">${ic('chispa')}</button></div>`).join('')}</details>`;
        if (f !== 'persona' && f !== 'grupo' && lista.length > 1) html += `<p class="pista" style="text-align:center;margin-top:12px"><button class="link" data-chorden>${estado.chOrden === 'recientes' ? 'Ordenar por importancia' : 'Ordenar por más recientes'}</button></p>`;
      }
      if (!(d.chats || []).length && !d.mails.length && !(d.quietos || []).length) html += `<div class="aviso-card glass"><b>Todavía no hay resúmenes</b>Se arman cada vez que leo tus chats (cada 2 h y en los resúmenes de 8:30 y 20:30).<button class="boton suave" data-analizar>${ic('chispa')} Leer ahora</button></div>`;
      return html;
    },

    analisis() {
      const d = estado.analisis;
      const seg = `<div class="seg glass">${[7, 30, 90].map((n) => `<button data-dias="${n}" class="${estado.dias === n ? 'on' : ''}">${n === 7 ? '7 días' : n === 30 ? '30 días' : '90 días'}</button>`).join('')}</div>`;
      if (!d) return seg + esqueleto();
      const p = d.pendientes, a = d.actividad, c = d.cumples;
      const colores = { wa: 'var(--ok)', gmail: 'var(--primary)', sin_responder: 'var(--warn)', manual: 'var(--bad)' };
      const fuentes = p.porFuente.map((f) => ({ ...f, color: colores[f.fuente] }));
      const maxChat = Math.max(1, ...a.topChats.map((x) => x.n));
      const gem = d.gemini || { total: 0, limite: 900 };
      return seg + `
      <section class="hero brand">
        <div class="eyebrow">Cerraste</div>
        <div class="numero">${num(p.cerrados)}<small>${p.cerrados === 1 ? 'pendiente' : 'pendientes'}</small></div>
        <div class="chips"><span class="chip verde">${p.hechos} hechos</span>${p.descartados ? `<span class="chip">${p.descartados} descartados</span>` : ''}<span class="chip">${p.creados} nuevos</span>${p.vencidos ? `<span class="chip rojo">${plural(p.vencidos, 'vencido', 'vencidos')}</span>` : ''}</div>
        <div class="barra"><i style="width:${Math.min(100, p.tasaCierre ?? 0)}%"></i></div>
        <div class="pie"><span>Cerrados sobre nuevos</span><span>${p.tasaCierre == null ? '—' : p.tasaCierre + '%'}</span></div>
      </section>

      <div class="kpis">
        <div class="kpi glass"><div class="eyebrow">Abiertos</div><div class="v">${num(p.abiertos)}</div><div class="d">${p.vencidos ? `<span class="down">${plural(p.vencidos, 'vencido', 'vencidos')}</span>` : 'ninguno vencido'}</div></div>
        <div class="kpi glass"><div class="eyebrow">Días para cerrar</div><div class="v">${p.diasCierre == null ? '—' : p.diasCierre < 1 ? '&lt;1' : p.diasCierre}<small>${p.diasCierre == null ? '' : p.diasCierre < 1 ? 'día' : 'días'}</small></div><div class="d">${delta(p.cerrados, p.cerradosPrev) || 'sin datos previos'}</div></div>
        <div class="kpi glass"><div class="eyebrow">Tardás en contestar</div><div class="v">${a.respuestaHoras == null ? '—' : a.respuestaHoras < 1 ? '&lt;1' : Math.round(a.respuestaHoras)}<small>${a.respuestaHoras == null ? '' : 'horas'}</small></div><div class="d">${a.respuestasMedidas} respuestas medidas</div></div>
        <div class="kpi glass"><div class="eyebrow">Mensajes por día</div><div class="v">${num(a.porDia)}</div><div class="d">${a.recibidos} recibidos · ${a.enviados} tuyos</div></div>
      </div>

      ${d.insights.length ? `<div class="seccion"><span class="eyebrow">Lo que se ve</span></div><div class="tarjeta glass">${d.insights.map((x) => `<div class="insight ${esc(x.tono)}"><span class="p"></span><span>${esc(x.texto)}</span></div>`).join('')}</div>` : ''}

      <div class="seccion"><span class="eyebrow">Pendientes</span></div>
      <div class="tarjeta glass grafico"><h3>Nuevos vs. cerrados</h3><p>${d.dias === 7 ? 'Por día' : 'Por semana'}</p>${barrasDobles(p.serie, 'creados', 'cerrados', 'var(--g300)', 'var(--ok)')}<div class="leyenda"><span><i style="background:var(--g300)"></i>Nuevos</span><span><i style="background:var(--ok)"></i>Cerrados</span></div></div>

      <div class="tarjeta glass grafico" style="margin-top:10px;display:flex;gap:14px;align-items:center">
        ${dona(fuentes.map((f) => ({ v: f.abiertos, color: f.color })), p.abiertos, 'abiertos')}
        <div style="flex:1;min-width:0"><h3>De dónde vienen</h3><p>Pendientes abiertos por origen</p>${fuentes.some((f) => f.abiertos) ? fuentes.filter((f) => f.abiertos).map((f) => `<div class="hbar" style="padding:3px 0"><span style="display:inline-block;width:9px;height:9px;border-radius:3px;background:${f.color};flex:none"></span><span class="n" style="width:auto;flex:1">${esc(f.etiqueta)}</span><span class="c">${f.abiertos}</span></div>`).join('') : '<p>Sin pendientes abiertos.</p>'}</div>
      </div>

      <div class="seccion"><span class="eyebrow">Tus chats</span></div>
      <div class="tarjeta glass grafico"><h3>Mensajes recibidos</h3><p>${a.recibidos} en ${a.diasReales < d.dias ? `${a.diasReales} días (antes del 16/9 no se distinguía lo tuyo de lo recibido)` : `${d.dias} días`}</p>${area(a.serie, 'recibidos')}</div>
      ${a.topChats.length ? `<div class="tarjeta glass grafico" style="margin-top:10px"><h3>Dónde se habla más</h3><p>Mensajes recibidos por chat</p>${a.topChats.map((x) => `<div class="hbar"><span class="n">${x.grupo ? '👥 ' : ''}${esc(x.nombre)}</span><span class="b"><i style="width:${Math.round((x.n / maxChat) * 100)}%"></i></span><span class="c">${x.n}</span></div>`).join('')}</div>` : ''}
      <div class="tarjeta glass grafico" style="margin-top:10px"><h3>Cuándo te escriben</h3><p>${a.pico ? `Pico: ${esc(a.pico.dia)} a las ${a.pico.hora} h` : 'Sin datos todavía'}</p>${calor(a.calor)}</div>

      <div class="seccion"><span class="eyebrow">Cumpleaños</span></div>
      <div class="tarjeta glass grafico"><h3>Por mes</h3><p>${c.importan} te importan · ${c.sinMarcar} sin marcar</p>${barrasMes(c.porMes)}<div class="leyenda"><span><i style="background:var(--warn)"></i>Te importan</span><span><i style="background:var(--g300)"></i>Sin marcar</span></div></div>

      <div class="seccion"><span class="eyebrow">Inteligencia artificial</span></div>
      <div class="tarjeta glass grafico"><h3>Consultas a Gemini hoy</h3><p>${gem.total} de ${gem.limite} del plan gratis</p><div class="hbar"><span class="b"><i style="width:${Math.min(100, Math.round((gem.total / Math.max(gem.limite, 1)) * 100))}%"></i></span><span class="c">${Math.round((gem.total / Math.max(gem.limite, 1)) * 100)}%</span></div></div>`;
    },
  };

  const TITULOS = { hoy: null, pendientes: 'Pendientes', cumples: 'Cumpleaños', analisis: 'Análisis', chats: 'Chats y mails' };

  // Datos de cada vista. «Viejo» = hay que traerlo de nuevo, pero mientras se
  // sigue mostrando lo que había (nada de esqueletos ni parpadeos).
  const DATOS = { hoy: 'hoy', pendientes: 'pend', cumples: 'cumples', chats: 'chats', analisis: 'analisis' };
  const viejo = new Set();
  const cargando = {};
  async function cargar(v, forzar) {
    const k = DATOS[v];
    if (!k || (!forzar && estado[k] && !viejo.has(v))) return;
    if (cargando[v]) return cargando[v];
    cargando[v] = (async () => {
      try {
        estado[k] = await api(v === 'analisis' ? 'analisis?dias=' + estado.dias : v);
        viejo.delete(v);
        if (v === 'hoy') guardarLocal('cache:hoy', JSON.stringify(estado.hoy));
      } finally { delete cargando[v]; }
    })();
    return cargando[v];
  }

  function cabecera() {
    const d = estado.hoy;
    const h = new Date().getHours();
    const saludo = d?.saludo || (h < 13 ? 'Buen día' : h < 20 ? 'Buenas tardes' : 'Buenas noches');
    const titulo = TITULOS[estado.vista] || `${saludo}${d?.nombre ? ', ' + d.nombre : ''}`;
    const iniciales = (d?.nombre || 'JO').slice(0, 2).toUpperCase();
    return `<header class="top"><div class="logo brand">${esc(iniciales)}</div><div class="centro"><h1>${esc(titulo)}</h1><p>${esc(d?.fecha || '')}</p></div><button class="redondo glass" data-buscar-todo aria-label="Buscar">${ic('buscar')}</button><button class="redondo glass${estado.vista === 'analisis' ? ' on' : ''}" data-v="analisis" aria-label="Análisis">${ic('analisis')}</button><button class="redondo glass" data-ajustes aria-label="Ajustes">${ic('ajustes')}</button></header>`;
  }

  let ultimoHTML = '';
  function pintar(animar, numeros = animar) {
    const m = $('main');
    const cuerpo = cabecera() + (vistas[estado.vista] || vistas.hoy)();
    // Si nada cambió no se toca la pantalla (evita parpadeos al refrescar).
    if (cuerpo !== ultimoHTML || animar) {
      ultimoHTML = cuerpo;
      m.innerHTML = cabecera() + `<div class="${animar ? 'vista' : ''}">${(vistas[estado.vista] || vistas.hoy)()}</div>`;
      if (numeros) animarNumeros(m);
    }
    document.querySelectorAll('.dock a[data-v]').forEach((a) => a.classList.toggle('on', a.dataset.v === estado.vista));
    pintarSel();
    const urg = estado.hoy ? estado.hoy.pendientes.filter((p) => p.nivel === 'vencido' || p.nivel === 'hoy').length : 0;
    const b = $('#badge');
    b.style.display = urg ? '' : 'none';
    b.textContent = urg;
  }

  function pintarSel() {
    const bar = $('#selbar');
    const s = estado.sel;
    if (!s || (s.tipo === 'p' && estado.vista !== 'pendientes') || (s.tipo === 'c' && estado.vista !== 'cumples')) { bar.classList.remove('on'); document.body.classList.remove('con-sel'); return; }
    const n = s.ids.size;
    bar.innerHTML = `<span class="n">${n ? plural(n, 'elegido', 'elegidos') : 'Elegí de la lista'}</span><button class="neu" data-seltodos>Todos</button>`
      + (s.tipo === 'p'
        ? `<button class="mal" data-selaccion="descartado"${n ? '' : ' disabled'}>${ic('x')} Descartar</button><button class="ok" data-selaccion="hecho"${n ? '' : ' disabled'}>${ic('check')} Hecho</button>`
        : `<button class="mal" data-selaccion="no"${n ? '' : ' disabled'}>${ic('x')} Ocultar</button><button class="est" data-selaccion="si"${n ? '' : ' disabled'}>${ic('estrella')} Avisar</button>`);
    bar.classList.add('on');
    document.body.classList.add('con-sel');
  }

  async function accionMasiva(que) {
    const s = estado.sel;
    const ids = [...s.ids];
    if (!ids.length) return;
    const r = s.tipo === 'p' ? await api('pendientes', { accion: que, ids }).catch(() => ({})) : await api('cumples', { accion: que, ids }).catch(() => ({}));
    if (!r.ok) return toast('No se pudo');
    toast(s.tipo === 'p' ? `${que === 'hecho' ? 'Hechos' : 'Descartados'}: ${ids.length}` : `${que === 'si' ? '⭐ Te aviso' : 'Ocultos'}: ${ids.length}`);
    estado.sel = null;
    refrescar();
  }

  function hojaEvento(el) {
    const clave = el.dataset.ev;
    const e = estado.ev[clave] || {};
    abrirHoja(`<h2>${esc(el.dataset.evt)}</h2><div class="meta">${esc(el.dataset.evc)}${el.dataset.evo ? ' · ' + esc(el.dataset.evo) : ''}</div>
      ${citaHTML(e)}
      ${e.pid && e.confirmado == null && e.fuente === 'wa' ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px"><button class="boton peligro" data-noconf="${e.pid}">${ic('x')} No es para mí</button><button class="boton ok" data-confirmar="${e.pid}">${ic('check')} Sí, va</button></div>` : ''}
      ${e.gcal ? `<a class="boton suave full" style="margin-bottom:10px;text-decoration:none" href="${esc(e.gcal)}" target="_blank" rel="noopener">${ic('evento')} Agregar a Google Calendar</a>` : ''}
      ${e.pid && e.confirmado == null && e.fuente === 'wa' ? '' : `<p class="meta" style="margin-top:-6px">Si ya lo resolviste (por ejemplo, la factura ya está pagada) o no te interesa, lo saco de la app. ${/Calendar|Calendario/.test(el.dataset.evo) ? 'No se borra de tu calendario.' : ''}</p>
      <button class="boton ok full" data-ocultar-ev="${esc(clave)}">${ic('check')} Ya está, sacarlo</button>`}`);
  }

  // Navegar a una vista (o refrescar la actual). Si ya hay datos se muestran al
  // instante y se actualizan por detrás; la animación de entrada es solo al
  // cambiar de pestaña, y al refrescar se conserva la posición del scroll.
  async function ir(v, forzar) {
    const destino = vistas[v] ? v : 'hoy';
    const cambio = destino !== estado.vista || !ultimoHTML;
    estado.vista = destino;
    if (location.hash !== '#' + estado.vista) history.replaceState(null, '', '#' + estado.vista);
    const k = DATOS[estado.vista];
    const habia = Boolean(estado[k]);
    if (cambio) { pintar(habia, false); window.scrollTo(0, 0); }
    const y = window.scrollY;
    try {
      await Promise.all([cargar(estado.vista, forzar), estado.hoy && estado.vista !== 'hoy' ? null : cargar('hoy')]);
    } catch (e) {
      if (!habia) toast('No pude cargar. ¿Hay conexión?');
    }
    if (estado.vista !== destino) return; // el usuario ya se fue a otra pestaña
    pintar(!habia, !habia);
    if (!cambio) window.scrollTo(0, y);
  }

  // Marca todo para refrescar sin borrar lo que se ve.
  const invalidar = () => { Object.keys(DATOS).forEach((v) => viejo.add(v)); };
  const refrescar = () => { invalidar(); return ir(estado.vista, true); };

  function buscarPendiente(id) {
    return [...(estado.hoy?.pendientes || []), ...(estado.pend?.abiertos || []), ...(estado.busqueda?.pendientes || [])].find((p) => p.id === id);
  }

  async function accion(id, que, extra = {}) {
    const fila = document.querySelector(`.fila[data-p="${id}"]`);
    if (fila && que !== 'posponer') fila.classList.add('sale');
    const r = await api('pendientes', { id, accion: que, ...extra }).catch(() => ({ ok: false }));
    if (!r.ok) { if (fila) fila.classList.remove('sale'); toast(r.error || 'No se pudo'); return; }
    if (que === 'hecho' || que === 'descartado') {
      toast(que === 'hecho' ? 'Hecho ✓' : 'Descartado', async () => { await api('pendientes', { id, accion: 'reabrir' }); refrescar(); });
      // Se saca de la lista al toque (sin esperar al servidor) y después se refresca.
      setTimeout(() => {
        if (estado.hoy) estado.hoy.pendientes = estado.hoy.pendientes.filter((p) => p.id !== id);
        if (estado.pend) estado.pend.abiertos = estado.pend.abiertos.filter((p) => p.id !== id);
        pintar(false);
        refrescar();
      }, 260);
      return;
    }
    if (que === 'posponer') toast('Pospuesto para ' + (r.cuando || 'otra fecha'));
    refrescar();
  }

  function hojaPendiente(p) {
    abrirHoja(`<h2>${esc(p.titulo)}</h2><div class="meta">${esc(p.origen || '')}${p.cuando ? ' · ' + esc(p.cuando) : ''} · #${p.id}${p.creado ? ` · detectado ${esc(p.creado)}` : ''}</div>
      ${citaHTML(p)}
      <span class="eyebrow">Posponer</span>
      <div class="opciones"><button data-pos="mañana">Mañana</button><button data-pos="lunes">Lunes</button><button data-pos="en 7 días">En 1 semana</button></div>
      <input type="date" class="campo" data-fecha aria-label="Elegir otra fecha" style="margin-bottom:14px">
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button class="boton peligro" data-descartar>${ic('x')} Descartar</button><button class="boton ok" data-hecho-hoja>${ic('check')} Hecho</button></div>`);
    $('#hoja').dataset.p = p.id;
  }

  function hojaAsistente() {
    const modo = estado.modoAsist;
    const sug = modo === 'nuevo'
      ? ['Llamar al plomero mañana a las 10', 'Pagar el club el viernes', 'Comprar regalo para el sábado']
      : ['¿Qué tengo hoy?', '¿Qué dijeron del acto?', 'pendientes', 'ayuda'];
    abrirHoja(`<div class="seg" style="background:var(--g100)"><button data-modo="nuevo" class="${modo === 'nuevo' ? 'on' : ''}">Nuevo pendiente</button><button data-modo="preguntar" class="${modo === 'preguntar' ? 'on' : ''}">Preguntar</button></div>
      ${modo === 'preguntar' ? `<div class="chat">${estado.chat.map((m) => `<div class="msj ${m.de} ${m.de === 'yo' ? 'brand' : ''}">${m.de === 'yo' ? esc(m.texto) : m.html}</div>`).join('') || '<p class="meta" style="margin:4px 0">Preguntame por tus chats, o decime «listo 3», «posponer 3 viernes», «ya hablé con Marta».</p>'}</div>` : '<p class="meta" style="margin:4px 0 10px">Escribilo como te salga: entiendo «mañana», «el jueves a las 18», «15/12».</p>'}
      <div class="sug">${sug.map((s) => `<button data-sug="${esc(s)}">${esc(s)}</button>`).join('')}</div>
      <form class="enviar" data-asist><input class="campo" name="t" placeholder="${modo === 'nuevo' ? 'Qué hay que hacer…' : 'Escribile al asistente…'}" autocomplete="off"><button class="boton brand" aria-label="Enviar">${ic('enviar')}</button></form>`);
    $('.fab').classList.add('abierto');
    setTimeout(() => $('#hoja input[name=t]')?.focus(), 350);
  }

  // Ajustes: estado real de cada conexión (lo que antes había que ir a ver al
  // panel) y accesos a la configuración.
  async function hojaAjustes() {
    const fila = (icono, titulo, valor, ok, href) => `<a href="${href || '#'}"${href ? '' : ' data-nada'}>${ic(icono)}<span>${esc(titulo)}<br><small style="font-weight:500;color:${ok === false ? 'var(--bad)' : ok === 'ojo' ? 'var(--warn)' : 'var(--g500)'}">${ok === false ? '● ' : ok === 'ojo' ? '● ' : '<span style="color:var(--ok)">●</span> '}${esc(valor)}</small></span>${href ? ic('derecha', 'cv') : ''}</a>`;
    abrirHoja('<h2>Ajustes</h2><div class="meta">Cargando el estado…</div>');
    let e = {};
    try { e = await api('estado'); } catch {}
    const g = e.gemini || { total: 0, limite: 900 };
    abrirHoja(`<h2>Ajustes</h2><div class="meta">Estado de las conexiones${e.proximoResumen ? ` · próximo resumen ${esc(e.proximoResumen)}` : ''}</div>
      <span class="eyebrow">Conexiones</span>
      <div class="tarjeta glass lista" style="margin:8px 0 14px">
        ${fila('responder', 'WhatsApp', e.whatsapp === 'conectado' ? 'Conectado, escuchando tus chats' : `Estado: ${e.whatsapp || 'desconocido'}`, e.whatsapp === 'conectado' ? true : false, e.whatsapp === 'conectado' ? null : '/sesion')}
        ${fila('mail', 'Gmail y Google Calendar', e.google ? (e.google.atrasado ? `Última carga ${e.google.hace}: la tarea automática no está corriendo` : `Última carga ${e.google.hace}`) : 'Sin conectar', e.google ? (e.google.atrasado ? 'ojo' : true) : false, '/google')}
        ${fila('telefono', 'Calendario del iPhone', e.iphone ? (e.iphone.via === 'google' ? 'Entra por Google (calendario JaviePhone)' : `Atajo · ${e.iphone.hace}`) : 'Sin conectar', e.iphone ? true : false, '/iphone')}
        ${fila('chispa', 'Notificaciones', e.ntfy ? (e.notificaciones === 'ntfy' ? 'Por ntfy (WhatsApp queda para comandos)' : `Por ${e.notificaciones}`) : 'Solo WhatsApp (falta NTFY_TOPIC)', e.ntfy ? true : 'ojo', null)}
        ${fila('analisis', 'Gemini (plan gratis)', `${g.total} de ${g.limite} consultas hoy · ${e.mensajesEnEspera ?? 0} mensajes esperan el próximo resumen`, g.total < g.limite * 0.9 ? true : 'ojo', null)}
      </div>
      <span class="eyebrow">Notificaciones</span>
      <div class="tarjeta glass lista" style="margin:8px 0 14px">${await (async () => {
        const ep = await estadoPush();
        const txt = { activo: 'Activas: al tocarlas se abre la app', inactivo: 'Tocá para recibirlas acá y que abran la app (reemplazan a ntfy)', bloqueado: 'Bloqueadas en Ajustes del iPhone → Notificaciones', 'no-soportado': navigator.standalone ? 'Este iPhone no las admite (requiere iOS 16.4+)' : 'Abrí la app desde el ícono de inicio para activarlas' }[ep];
        return `<a href="#" ${ep === 'inactivo' ? 'data-activar-push' : 'data-nada'}>${ic('chispa')}<span>Notificaciones de la app<br><small style="font-weight:500;color:${ep === 'activo' ? 'var(--ok)' : 'var(--g500)'}">${esc(txt)}</small></span>${ep === 'inactivo' ? ic('derecha', 'cv') : ''}</a>`;
      })()}</div>
      <span class="eyebrow">Acciones</span>
      <div class="tarjeta glass lista" style="margin-top:8px">
        <a href="#" data-resumen>${ic('chispa')}<span>Armar un resumen ahora</span>${ic('derecha', 'cv')}</a>
        <a href="/reportes">${ic('documento')}<span>Resúmenes anteriores${e.ultimoResumen ? `<br><small style="font-weight:500;color:var(--g500)">último ${esc(e.ultimoResumen)}</small>` : ''}</span>${ic('derecha', 'cv')}</a>
        <a href="/configurar">${ic('grupos')}<span>Grupos, intereses y nombre</span>${ic('derecha', 'cv')}</a>
        <a href="/panel">${ic('ajustes')}<span>Panel completo</span>${ic('derecha', 'cv')}</a>
      </div>`);
  }

  function hojaNuevoCumple() {
    abrirHoja(`<h2>Agregar cumpleaños</h2><div class="meta">Queda marcado como importante.</div>
      <form data-cumple style="display:grid;gap:10px"><input class="campo" name="n" placeholder="Nombre" required autocomplete="off"><div style="display:grid;grid-template-columns:96px 1fr;gap:8px"><input class="campo" name="d" placeholder="Día" inputmode="numeric" pattern="[0-9]*" maxlength="2" required aria-label="Día"><select class="campo" name="m" required aria-label="Mes"><option value="">Mes</option>${MESES.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('')}</select></div><button class="boton brand full">${ic('cumples')} Agregar</button></form>`);
  }

  async function marcarCumple(id, marca, el) {
    const actual = [...(estado.cumples?.cumples || []), ...(estado.hoy?.cumples.sinMarcar || []), ...(estado.hoy?.cumples.importan || [])].find((c) => c.id === id);
    const valor = marca === 'si' ? 1 : 0;
    const accionC = actual && actual.interesa === valor ? 'nada' : marca;
    const r = await api('cumples', { accion: accionC, ids: [id] });
    if (!r.ok) return toast('No se pudo');
    for (const l of [estado.cumples?.cumples, estado.hoy?.cumples.sinMarcar, estado.hoy?.cumples.importan]) (l || []).forEach((c) => { if (c.id === id) c.interesa = accionC === 'nada' ? null : valor; });
    toast(accionC === 'si' ? '⭐ Te aviso' : accionC === 'no' ? 'Oculto: no lo muestro más' : 'Sin marcar');
    viejo.add('analisis');
    if (estado.vista === 'hoy') { const card = el && el.closest && el.closest('.cumple-card'); if (card) { card.style.transition = 'opacity .25s,transform .25s'; card.style.opacity = '0'; card.style.transform = 'scale(.9)'; } setTimeout(refrescar, 260); } else { viejo.add('hoy'); pintar(false); }
  }

  const leerLocal = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const guardarLocal = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  function ayudaPendientes(vacio) {
    return `<div class="ayuda-card glass">${vacio ? '<b>✨ No tenés nada para resolver</b>' : '<b>Qué aparece acá</b>'}
      <ul><li>💬 Lo que te pidieron o prometiste en WhatsApp («quedamos en…», «¿me pasás…?»)</li><li>💬 Chats donde te escribieron y no contestaste</li><li>⏳ Lo que pediste o preguntaste vos y no te contestaron (te aviso)</li><li>📧 Mails con algo para hacer o con vencimiento</li><li>✍️ Lo que anotás vos con el botón <b>+</b> del medio («llamar al plomero el jueves»)</li></ul>
      <p>Los planes con fecha (un asado, una reunión) van a <b>Agenda</b>. Para cerrar algo tocá el círculo o deslizá →; tocá el resto para ver de dónde salió.</p>
      ${vacio ? `${lecturaHTML(estado.hoy && estado.hoy.lectura)}` : '<button class="link" data-ayuda-ok>Entendido</button>'}</div>`;
  }

  // Hoja de un cumpleaños: datos, ideas de regalo y acciones.
  function buscarCumple(id) {
    return [...(estado.cumples?.cumples || []), ...(estado.hoy?.cumples.importan || []), ...(estado.hoy?.cumples.sinMarcar || []), ...(estado.busqueda?.cumples || [])].find((c) => c.id === id);
  }
  function hojaCumple(c) {
    abrirHoja(`<h2>${esc(c.nombre)}</h2><div class="meta">${esc(c.dias === 0 ? '¡hoy!' : c.cuando)}${c.edad ? ` · cumple ${c.edad}` : ''} · ${esc(c.sugerido ? '⭐ en tus chats' : FUENTE[c.fuente] || '')}${c.nota ? ` · ${esc(c.nota)}` : ''}</div>
      <span class="eyebrow">Ideas de regalo</span>
      <form data-ideas="${c.id}" style="display:grid;gap:8px;margin:8px 0 14px"><textarea class="campo" name="t" rows="3" placeholder="Ej.: le gusta el café de especialidad, habló de un libro de Harari…">${esc(c.ideas || '')}</textarea><button class="boton suave">${ic('check')} Guardar ideas</button></form>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${c.interesa === 0 ? '' : `<button class="boton peligro" data-marca-hoja="no" data-id="${c.id}">${ic('x')} Ocultar</button>`}${c.interesa === 1 ? '' : `<button class="boton ok" data-marca-hoja="si" data-id="${c.id}">${ic('estrella')} Avisarme</button>`}</div>
      ${c.wa ? `<a class="boton suave full" style="margin-top:8px;text-decoration:none" href="${esc(c.wa)}" target="_blank" rel="noopener">${ic('responder')} Saludar</a>` : ''}`);
  }

  // Búsqueda en todo.
  let tBuscar;
  function hojaBuscar() {
    abrirHoja(`<label class="buscar" style="background:var(--g100)">${ic('buscar')}<input data-buscar-global placeholder="Buscar en chats, mails, agenda, cumples…" autocomplete="off"></label><div id="resbusq"><p class="meta">Escribí un nombre o un tema: «Didi», «asado», «Edenor».</p></div>`);
    setTimeout(() => $('[data-buscar-global]')?.focus(), 300);
  }
  function pintarBusqueda(r) {
    const caja = $('#resbusq');
    if (!caja) return;
    estado.busqueda = r;
    estado.citas = [];
    if (!r.total) { caja.innerHTML = `<p class="meta">Nada con «${esc(r.q)}».</p>`; return; }
    const bloque = (t, html) => (html ? `<span class="eyebrow">${t}</span><div class="tarjeta glass lista-busq">${html}</div>` : '');
    caja.innerHTML = bloque('Pendientes', r.pendientes.map((p) => `<div class="fila" data-p="${p.id}"><div class="cuerpo"><div class="tit">${esc(p.titulo)}</div><div class="sub">${esc(p.origen || '')}${p.cuando ? ' · ' + esc(p.cuando) : ''}</div></div></div>`).join(''))
      + bloque('Agenda', r.agenda.map((e) => { estado.ev[e.clave] = e; return `<div class="ev" data-ev="${esc(e.clave)}" data-evt="${esc(e.titulo)}" data-evc="${esc(e.cuando || '')}" data-evo="${esc(e.origen || '')}"><div class="hora">${esc(e.diaTexto)}</div><div class="linea"></div><div class="cuerpo"><div class="tit">${esc(e.titulo)}</div><div class="sub">${esc(e.origen || '')}</div></div></div>`; }).join(''))
      + bloque('Cumpleaños', r.cumples.map((c) => `<div class="fila" data-cumple-abrir="${c.id}"><span class="tile ${c.interesa === 1 ? 'imp' : c.interesa === 0 ? 'off' : ''}"><b>${c.dia}</b><small>${MES3[c.mes - 1]}</small></span><div class="cuerpo"><div class="tit">${esc(c.nombre)}</div><div class="sub">${esc(c.interesa === 1 ? '⭐ te aviso' : c.interesa === 0 ? 'oculto' : 'sin marcar')} · ${esc(FUENTE[c.fuente] || '')}</div></div></div>`).join(''))
      + bloque('En tus chats', r.temas.map((t) => `<div class="tema r2"${t.cita.length ? ` data-cita="${estado.citas.push(t) - 1}"` : ''}><span class="pt"></span><span><b>${esc(t.chat)}</b>: ${esc(t.texto)}${t.cita.length ? ' <span class="vercita">ver mensaje</span>' : ''}</span></div>`).join(''))
      + bloque('Mails', r.mails.map((m) => `<div class="mailrow"><div class="cuerpo"><div class="tit" style="font-size:13.5px">${esc(m.resumen || m.asunto)}</div><div class="sub">${esc(m.de)} · ${esc(m.hace)}</div></div></div>`).join(''))
      + bloque('Mensajes', r.mensajes.map((m) => `<div class="tema"${` data-cita="${estado.citas.push({ texto: m.chat, cita: [{ texto: m.texto, de: m.de, cuando: m.cuando }] }) - 1}"`}><span class="pt"></span><span><b>${esc(m.chat)}</b> · ${esc(m.de)}: ${esc(m.texto.slice(0, 120))}${m.texto.length > 120 ? '…' : ''} <span class="de">${esc(m.cuando)}</span></span></div>`).join(''));
  }

  // ── Revisar cumpleaños de a uno (mazo de cartas) ──
  const cumplePorId = (id) => (estado.cumples?.cumples || []).find((c) => c.id === id);
  function abrirRevisar(filtro) {
    const cola = (estado.cumples?.cumples || []).filter(filtro || ((c) => c.interesa === null)).sort((a, b) => b.sugerido - a.sugerido || a.dias - b.dias).map((c) => c.id);
    if (!cola.length) return toast('No queda nada para revisar');
    estado.revisar = { cola, i: 0, si: 0, no: 0, hist: [] };
    pintarRevisar();
  }
  function cerrarRevisar() {
    estado.revisar = null;
    viejo.add('hoy'); viejo.add('analisis');
    pintarRevisar();
    pintar(false);
  }
  function pintarRevisar() {
    const r = estado.revisar;
    const el = $('#revisar');
    if (!r) { el.classList.remove('on'); el.innerHTML = ''; document.body.style.overflow = ''; return; }
    document.body.style.overflow = 'hidden';
    el.classList.add('on');
    const total = r.cola.length;
    const cab = `<div class="cab"><button class="redondo glass" data-rev-cerrar aria-label="Cerrar">${ic('x')}</button><div class="prog"><i style="width:${Math.round((r.i / total) * 100)}%"></i></div><span class="cuenta">${Math.min(r.i + 1, total)} de ${total}</span><button class="redondo glass" data-rev-deshacer aria-label="Deshacer"${r.hist.length ? '' : ' disabled'}>${ic('deshacer')}</button></div>`;
    if (r.i >= total) {
      el.innerHTML = cab + `<div class="fin"><div class="gran">🎉</div><h2>Pila revisada</h2><p>${r.si} quedaron para que te avise y ${r.no} ocultos. Los podés cambiar cuando quieras desde la lista.</p><button class="boton brand full" data-rev-cerrar>Volver a la lista</button></div>`;
      return;
    }
    const carta = (c, atras) => `<div class="carta ${atras ? 'atras glass' : 'brand'}"${atras ? '' : ' id="carta"'}>${atras ? '' : '<span class="sello si">AVISAR</span><span class="sello no">OCULTAR</span>'}
      <div class="gran">${c.dias === 0 ? '🎉' : '🎂'}</div><h2>${esc(c.nombre)}</h2>
      <div class="fecha">${c.dias === 0 ? '¡Hoy!' : c.dias === 1 ? 'Mañana' : `${esc(c.cuando)} · en ${c.dias} días`}${c.edad ? ` · cumple ${c.edad}` : ''}</div>
      <div class="chips">${c.sugerido ? '<span class="chip ambar">⭐ Está en tus chats</span>' : ''}${FUENTE[c.fuente] ? `<span class="chip">${esc(FUENTE[c.fuente])}</span>` : ''}${c.nota ? `<span class="chip">${esc(c.nota)}</span>` : ''}</div></div>`;
    const c = cumplePorId(r.cola[r.i]);
    const sig = cumplePorId(r.cola[r.i + 1]);
    el.innerHTML = cab + `<div class="mazo">${sig ? carta(sig, true) : ''}${carta(c, false)}</div>
      <div class="botones"><button class="b-no" data-rev="no" aria-label="Ocultar">${ic('x')}</button><button class="b-salto" data-rev="saltar" aria-label="Saltar">${ic('saltar')}</button><button class="b-si" data-rev="si" aria-label="Avisarme">${ic('estrella')}</button></div>
      <p class="ayuda">Deslizá → para que te avise · ← para ocultar · ⏭ para decidir después</p>`;
    armarSwipeCarta();
  }
  function decidir(que) {
    const r = estado.revisar;
    if (!r || r.i >= r.cola.length || r.ocupado) return;
    r.ocupado = true;
    const id = r.cola[r.i];
    const c = cumplePorId(id);
    const el = $('#carta');
    if (el) {
      el.style.transition = 'transform .26s ease-in,opacity .26s';
      el.style.transform = que === 'si' ? 'translateX(130%) rotate(16deg)' : que === 'no' ? 'translateX(-130%) rotate(-16deg)' : 'translateY(-40px) scale(.9)';
      el.style.opacity = '0';
    }
    r.hist.push({ id, que, prev: c.interesa });
    r.i++;
    if (que !== 'saltar') {
      r[que]++;
      c.interesa = que === 'si' ? 1 : 0;
      api('cumples', { accion: que, ids: [id] }).catch(() => toast('No se pudo guardar'));
    }
    setTimeout(() => { r.ocupado = false; pintarRevisar(); }, 230);
  }
  function deshacerRevisar() {
    const r = estado.revisar;
    const h = r && r.hist.pop();
    if (!h) return;
    r.i--;
    if (h.que !== 'saltar') {
      r[h.que]--;
      const c = cumplePorId(h.id);
      c.interesa = h.prev;
      api('cumples', { accion: h.prev === 1 ? 'si' : h.prev === 0 ? 'no' : 'nada', ids: [h.id] }).catch(() => {});
    }
    pintarRevisar();
  }
  function armarSwipeCarta() {
    const c = $('#carta');
    if (!c) return;
    let x0 = null;
    let dx = 0;
    const sellos = (v) => { c.querySelector('.sello.si').style.opacity = Math.max(0, Math.min(1, v / 90)); c.querySelector('.sello.no').style.opacity = Math.max(0, Math.min(1, -v / 90)); };
    c.addEventListener('pointerdown', (e) => { x0 = e.clientX; dx = 0; c.setPointerCapture?.(e.pointerId); c.style.transition = 'none'; });
    c.addEventListener('pointermove', (e) => { if (x0 == null) return; dx = e.clientX - x0; c.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`; sellos(dx); });
    const fin = () => {
      if (x0 == null) return;
      x0 = null;
      if (dx > 90) return decidir('si');
      if (dx < -90) return decidir('no');
      c.style.transition = '';
      c.style.transform = '';
      sellos(0);
    };
    c.addEventListener('pointerup', fin);
    c.addEventListener('pointercancel', fin);
  }
  document.addEventListener('keydown', (e) => {
    if (!estado.revisar) return;
    if (e.key === 'ArrowRight') decidir('si');
    else if (e.key === 'ArrowLeft') decidir('no');
    else if (e.key === 'ArrowDown' || e.key === ' ') decidir('saltar');
    else if (e.key === 'Escape') cerrarRevisar();
  });

  // ── Deslizar un pendiente: → hecho, ← posponer ──
  let sw = null;
  let swHace = 0;
  document.addEventListener('touchstart', (e) => {
    const f = e.target.closest('.fila[data-p]');
    if (!f || estado.sel || e.target.closest('button')) return;
    sw = { f, x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, activo: false };
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!sw) return;
    const dx = e.touches[0].clientX - sw.x;
    const dy = e.touches[0].clientY - sw.y;
    if (!sw.activo) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { sw = null; return; }
      if (Math.abs(dx) < 10) return;
      sw.activo = true;
      sw.f.classList.add('desliza');
    }
    sw.dx = dx;
    sw.f.style.transform = `translateX(${dx}px)`;
    sw.f.classList.toggle('sw-der', dx > 50);
    sw.f.classList.toggle('sw-izq', dx < -50);
  }, { passive: true });
  document.addEventListener('touchend', () => {
    if (!sw) return;
    const { f, dx, activo } = sw;
    sw = null;
    if (!activo) return;
    swHace = Date.now();
    f.classList.remove('desliza', 'sw-der', 'sw-izq');
    f.style.transform = '';
    const id = Number(f.dataset.p);
    if (dx > 90) return accion(id, 'hecho');
    if (dx < -90) { const p = buscarPendiente(id); if (p) hojaPendiente(p); }
  });

  // ── Eventos ──
  document.addEventListener('click', async (ev) => {
    const t = ev.target.closest('button,a,.fila[data-p],.fila[data-selp],.fila[data-selc],.ev[data-ev],.fila.conf[data-ev],.tema[data-cita],[data-cumple-abrir],[data-revisar],#velo');
    if (!t) return;
    if (Date.now() - swHace < 350) return;
    if (t.dataset.rev) return decidir(t.dataset.rev);
    if ('ayudaOk' in t.dataset) { guardarLocal('ayudaPend', '1'); return pintar(false); }
    if ('buscarTodo' in t.dataset) return hojaBuscar();
    if (t.dataset.cumpleAbrir) { const c = buscarCumple(Number(t.dataset.cumpleAbrir)); return c && hojaCumple(c); }
    if (t.dataset.marcaHoja) { cerrarHoja(); return marcarCumple(Number(t.dataset.id), t.dataset.marcaHoja, t); }
    if (t.dataset.elegir) {
      const r = await api('cumples', { accion: 'elegir', id: Number(t.dataset.elegir), otros: t.dataset.otros.split(',').map(Number) }).catch(() => ({}));
      toast(r.ok ? 'Listo: quedó una sola fecha' : 'No se pudo');
      return refrescar();
    }
    if (t.dataset.distintos) {
      const r = await api('cumples', { accion: 'distintos', ids: t.dataset.distintos.split(',').map(Number) }).catch(() => ({}));
      toast(r.ok ? 'Listo: quedan como personas distintas' : 'No se pudo');
      return refrescar();
    }
    if ('revisarOcultos' in t.dataset) return abrirRevisar((c) => c.interesa === 0 && c.sugerido && c.autoOculto);
    if (t.dataset.dejarOcultos) {
      const r = await api('cumples', { accion: 'dejar-ocultos', ids: t.dataset.dejarOcultos.split(',').map(Number) }).catch(() => ({}));
      toast(r.ok ? 'Listo, quedan ocultos' : 'No se pudo');
      return refrescar();
    }
    if (t.dataset.confirmar || t.dataset.noconf) {
      ev.stopPropagation();
      const id = Number(t.dataset.confirmar || t.dataset.noconf);
      const si = Boolean(t.dataset.confirmar);
      cerrarHoja();
      const fila = t.closest('.fila');
      if (fila) fila.classList.add('sale');
      const r = await api('pendientes', si ? { accion: 'confirmar', id } : { accion: 'descartado', id }).catch(() => ({}));
      if (!r.ok) { if (fila) fila.classList.remove('sale'); return toast('No se pudo'); }
      toast(si ? 'Agendado ✓' : 'Listo, lo saco', si ? null : async () => { await api('pendientes', { id, accion: 'reabrir' }); refrescar(); });
      invalidar();
      return setTimeout(refrescar, 260);
    }
    if (t.dataset.anotar) {
      const r = await api('pendientes', { accion: 'crear', texto: t.dataset.anotar }).catch(() => ({}));
      toast(r.ok ? 'Anotado' + (r.cuando ? ' para ' + r.cuando : '') : 'No se pudo');
      return refrescar();
    }
    if (t.dataset.frio) { guardarLocal('frio:' + t.dataset.frio, '1'); return pintar(false); }
    if ('analizar' in t.dataset) {
      t.disabled = true;
      toast('Leyendo tus chats… puede tardar un minuto');
      const r = await api('analizar', {}).catch(() => ({}));
      if (r.enCurso) { toast('Sigo leyendo: actualizo en un rato'); setTimeout(() => { refrescar(); }, 30000); }
      else toast(r.ok ? (r.mensajes ? `Listo: leí ${plural(r.mensajes, 'mensaje nuevo', 'mensajes nuevos')}` : 'Listo: no había mensajes nuevos') : 'No pude leer ahora');
      return refrescar();
    }
    if (t.dataset.evok) {
      const clave = t.dataset.evok;
      const fila = t.closest('.ev');
      if (fila) fila.classList.add('sale');
      const r = await api('agenda', { accion: 'ocultar', clave }).catch(() => ({}));
      if (!r.ok) { if (fila) fila.classList.remove('sale'); return toast('No se pudo'); }
      toast('Listo, ya no aparece', async () => { await api('agenda', { accion: 'mostrar', clave }); refrescar(); });
      invalidar();
      return setTimeout(refrescar, 260);
    }
    if (t.dataset.cita !== undefined && t.classList.contains('tema')) {
      const x = estado.citas[Number(t.dataset.cita)];
      return x && abrirHoja(`<h2>${esc(x.texto)}</h2>${x.de ? `<div class="meta">${esc(x.de)}</div>` : ''}${citaHTML(x)}`);
    }
    if ('revCerrar' in t.dataset) return cerrarRevisar();
    if ('revDeshacer' in t.dataset) return deshacerRevisar();
    if ('revisar' in t.dataset) return abrirRevisar();
    if ('irRevisar' in t.dataset) { ev.preventDefault(); await ir('cumples'); return abrirRevisar(); }
    if (t.dataset.mes) { const m = Number(t.dataset.mes); estado.cMes = estado.cMes === m ? null : m; return pintar(false); }
    if ('orden' in t.dataset) { estado.cOrden = estado.cOrden === 'az' ? 'fecha' : 'az'; return pintar(false); }
    if (t.dataset.cchip) { estado.cChip = estado.cChip === t.dataset.cchip ? null : t.dataset.cchip; return pintar(false); }
    if (t.dataset.pfuente) { estado.pFuente = t.dataset.pfuente; return pintar(false); }
    if (t.dataset.agdia !== undefined) { estado.agDia = t.dataset.agdia || null; return pintar(false); }
    if ('chorden' in t.dataset) { estado.chOrden = estado.chOrden === 'recientes' ? 'importancia' : 'recientes'; return pintar(false); }
    if (t.dataset.chfiltro) { estado.chFiltro = t.dataset.chfiltro; return pintar(false); }
    if (t.dataset.cerrarTema || t.dataset.cerrarChat) {
      ev.stopPropagation();
      const chat = t.dataset.chat || t.dataset.cerrarChat;
      const temaId = t.dataset.cerrarTema;
      const nodo = t.closest(temaId ? '.tema' : '.chatcard');
      if (nodo) nodo.classList.add('sale');
      const r = await api('chats', temaId ? { accion: 'cerrar-tema', chat, tema: temaId } : { accion: 'cerrar-chat', chat }).catch(() => ({}));
      if (!r.ok) { if (nodo) nodo.classList.remove('sale'); return toast('No se pudo'); }
      toast(temaId ? 'Listo, no lo muestro más' : 'Listo: vuelve si hay novedades', temaId ? async () => { await api('chats', { accion: 'abrir-tema', chat, tema: temaId }); refrescar(); } : null);
      return setTimeout(refrescar, 260);
    }
    if (t.dataset.preguntar) {
      estado.modoAsist = 'preguntar';
      hojaAsistente();
      const i = $('#hoja input[name=t]');
      i.value = `¿Qué se habló en ${t.dataset.preguntar}? ¿Hay algo que tenga que hacer yo?`;
      return $('#hoja form[data-asist]').requestSubmit();
    }
    if (t.id === 'velo') return cerrarHoja();
    if (t.dataset.selp || t.dataset.selc) {
      const id = Number(t.dataset.selp || t.dataset.selc);
      if (estado.sel.ids.has(id)) estado.sel.ids.delete(id); else estado.sel.ids.add(id);
      return pintar(false);
    }
    if (t.dataset.sel) { estado.sel = enSel(t.dataset.sel) ? null : { tipo: t.dataset.sel, ids: new Set() }; return pintar(false); }
    if ('seltodos' in t.dataset) {
      const ids = estado.sel.tipo === 'p' ? estado.visiblesP || [] : estado.visibles;
      estado.sel.ids = estado.sel.ids.size === ids.length ? new Set() : new Set(ids);
      return pintar(false);
    }
    if (t.dataset.selaccion) return accionMasiva(t.dataset.selaccion);
    if (t.dataset.ev !== undefined && (t.classList.contains('ev') || t.classList.contains('conf'))) return t.dataset.ev && hojaEvento(t);
    if (t.dataset.ocultarEv) {
      const r = await api('agenda', { accion: 'ocultar', clave: t.dataset.ocultarEv }).catch(() => ({}));
      cerrarHoja();
      if (!r.ok) return toast('No se pudo');
      toast('Listo, ya no aparece');
      return refrescar();
    }
    if (t.dataset.triage) {
      if (!confirm(`¿Ocultar ${t.dataset.triage} cumpleaños que no están en tus chats? Los podés recuperar desde «Ocultos».`)) return;
      const r = await api('cumples', { accion: 'triage' }).catch(() => ({}));
      if (!r.ok) return toast('No se pudo');
      toast(`Ocultos: ${r.ocultos}`);
      return refrescar();
    }
    if (t.dataset.filtroch) { estado.filtroCh = t.dataset.filtroch; return pintar(false); }
    if (t.dataset.v) { ev.preventDefault(); return ir(t.dataset.v); }
    if (t.classList.contains('fab')) { guardarLocal('fabVisto', '1'); $('#fabtip')?.remove(); }
    if (t.classList.contains('fab')) return $('#hoja').classList.contains('on') ? cerrarHoja() : hojaAsistente();
    if (t.dataset.hecho) { ev.stopPropagation(); t.classList.add('ok'); return accion(Number(t.dataset.hecho), 'hecho'); }
    if (t.dataset.p && t.classList.contains('fila')) { const p = buscarPendiente(Number(t.dataset.p)); return p && hojaPendiente(p); }
    const idHoja = Number($('#hoja').dataset.p);
    if (t.dataset.pos) { cerrarHoja(); return accion(idHoja, 'posponer', { fecha: t.dataset.pos }); }
    if ('descartar' in t.dataset) { cerrarHoja(); return accion(idHoja, 'descartado'); }
    if ('hechoHoja' in t.dataset) { cerrarHoja(); return accion(idHoja, 'hecho'); }
    if (t.dataset.reabrir) { await api('pendientes', { id: Number(t.dataset.reabrir), accion: 'reabrir' }); toast('Reabierto'); return refrescar(); }
    if (t.dataset.marca) return marcarCumple(Number(t.closest('[data-c]').dataset.c), t.dataset.marca, t);
    if (t.dataset.filtrop) { estado.filtroP = t.dataset.filtrop; return pintar(false); }
    if (t.dataset.filtroc) { estado.filtroC = t.dataset.filtroc; return pintar(false); }
    if (t.dataset.dias) { estado.dias = Number(t.dataset.dias); return ir('analisis', true); }
    if (t.dataset.modo) { estado.modoAsist = t.dataset.modo; return hojaAsistente(); }
    if (t.dataset.sug) { const i = $('#hoja input[name=t]'); i.value = t.dataset.sug; i.focus(); return; }
    if ('nada' in t.dataset) { ev.preventDefault(); return; }
    if ('ajustes' in t.dataset) return hojaAjustes();
    if ('activarPush' in t.dataset) { ev.preventDefault(); await activarPush(); return hojaAjustes(); }
    if ('nuevoCumple' in t.dataset) return hojaNuevoCumple();
    if ('resumen' in t.dataset) { ev.preventDefault(); cerrarHoja(); await api('resumen', {}); return toast('Armando el resumen: llega en un par de minutos'); }
  });

  document.addEventListener('change', (ev) => {
    if ('fecha' in ev.target.dataset && ev.target.value) { const id = Number($('#hoja').dataset.p); cerrarHoja(); accion(id, 'posponer', { fecha: ev.target.value }); }
  });

  document.addEventListener('input', (ev) => {
    if ('buscarGlobal' in ev.target.dataset) {
      const q = ev.target.value.trim();
      clearTimeout(tBuscar);
      if (q.length < 2) return;
      tBuscar = setTimeout(async () => { const r = await api('buscar?q=' + encodeURIComponent(q)).catch(() => null); if (r) pintarBusqueda(r); }, 300);
      return;
    }
    if (!('buscar' in ev.target.dataset)) return;
    const k = ev.target.dataset.buscar || 'c';
    estado.busq[k] = ev.target.value;
    const pos = ev.target.selectionStart;
    pintar(false);
    const i = $(`[data-buscar="${k}"]`);
    i.focus();
    i.setSelectionRange(pos, pos);
  });

  document.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.target;
    if ('asist' in f.dataset) {
      const texto = f.t.value.trim();
      if (!texto) return;
      if (estado.modoAsist === 'nuevo') {
        const r = await api('pendientes', { accion: 'crear', texto });
        if (!r.ok) return toast(r.error || 'No se pudo');
        cerrarHoja();
        toast('Anotado' + (r.cuando ? ' para ' + r.cuando : ''));
        return refrescar();
      }
      estado.chat.push({ de: 'yo', texto }, { de: 'bot', html: '<span style="color:var(--g500)">Pensando…</span>' });
      hojaAsistente();
      const r = await api('preguntar', { texto }).catch(() => ({}));
      estado.chat[estado.chat.length - 1].html = r.html || '⚠️ No pude responder.';
      invalidar();
      hojaAsistente();
      const h = $('#hoja');
      h.scrollTop = h.scrollHeight;
      cargar(estado.vista, true).then(() => pintar(false)).catch(() => {});
      return;
    }
    if (f.dataset.ideas) {
      const id = Number(f.dataset.ideas);
      const r = await api('cumples', { accion: 'ideas', id, texto: f.t.value }).catch(() => ({}));
      if (!r.ok) return toast('No se pudo');
      const c = buscarCumple(id);
      if (c) c.ideas = f.t.value.trim();
      cerrarHoja();
      toast('🎁 Ideas guardadas');
      return pintar(false);
    }
    if ('cumple' in f.dataset) {
      const dia = Number(f.d.value);
      const mes = Number(f.m.value);
      if (!(dia >= 1 && dia <= 31) || !(mes >= 1 && mes <= 12)) return toast('Elegí el día y el mes');
      const r = await api('cumples', { accion: 'agregar', nombre: f.n.value, dia, mes });
      if (!r.ok) return toast(r.error || 'No se pudo');
      cerrarHoja();
      toast('🎂 Agregado');
      invalidar();
      return ir('cumples');
    }
  });

  // El cartelito del + aparece quieto unas pocas veces y se va solo.
  const vecesTip = Number(leerLocal('fabTip') || 0);
  if (leerLocal('fabVisto') || vecesTip >= 3) $('#fabtip')?.remove();
  else { guardarLocal('fabTip', String(vecesTip + 1)); setTimeout(() => $('#fabtip')?.classList.add('fuera'), 6000); }
  window.addEventListener('hashchange', () => ir(location.hash.slice(1)));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !estado.sel && !estado.revisar) { refrescar(); } });
  // Notificaciones de la app (Web Push): en el iPhone funcionan con la app
  // agregada a la pantalla de inicio y abren la app, no Safari.
  const b64aBytes = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
  let registroSW = null;
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((r) => { registroSW = r; }).catch(() => {});
  async function estadoPush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'no-soportado';
    if (Notification.permission === 'denied') return 'bloqueado';
    const r = registroSW || (await navigator.serviceWorker.ready.catch(() => null));
    const sub = r && (await r.pushManager.getSubscription().catch(() => null));
    return sub ? 'activo' : 'inactivo';
  }
  async function activarPush() {
    try {
      if (!('PushManager' in window)) return toast(/iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone ? 'Primero agregá la app a la pantalla de inicio' : 'Este navegador no admite notificaciones');
      const permiso = await Notification.requestPermission();
      if (permiso !== 'granted') return toast('Sin permiso para notificar');
      const r = registroSW || (await navigator.serviceWorker.ready);
      const { clave } = await api('push/clave');
      const sub = (await r.pushManager.getSubscription()) || (await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64aBytes(clave) }));
      const res = await api('push/suscribir', { suscripcion: sub.toJSON() });
      toast(res.ok ? '🔔 Listo: las notificaciones abren la app' : 'No se pudo activar');
      if (res.ok) api('push/probar', {}).catch(() => {});
    } catch (e) { toast('No se pudo activar las notificaciones'); }
  }

  // Arranque instantáneo: lo último que se vio de Hoy se muestra mientras llega
  // lo nuevo, y después se precargan las otras pestañas para que abran al toque.
  try { const c = JSON.parse(leerLocal('cache:hoy') || 'null'); if (c && c.pendientes) { estado.hoy = c; viejo.add('hoy'); } } catch {}
  ir((location.hash || '#hoy').slice(1)).then(() => setTimeout(() => ['hoy', 'pendientes', 'cumples', 'chats'].forEach((v) => cargar(v).catch(() => {})), 1200));
}

function paginaApp({ nombre = '' } = {}) {
  const limpio = String(nombre).replace(/[<>&"']/g, '');
  const dock = (v, icono, etiqueta, extra = '') => `<a href="#${v}" data-v="${v}">${`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONOS[icono]}</svg>`}${etiqueta}${extra}</a>`;
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#f3f1ec" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#121517" media="(prefers-color-scheme: dark)">
<meta name="robots" content="noindex">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default"><meta name="apple-mobile-web-app-title" content="Asistente">
<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="icon" href="/icono.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<title>Asistente${limpio ? ` de ${limpio}` : ''}</title><style>${CSS}</style></head><body>
<main></main>
<div class="velo" id="velo"></div><div class="hoja" id="hoja" role="dialog" aria-modal="true"></div>
<div class="toast" id="toast" role="status"></div>
<div class="selbar glass-strong" id="selbar"></div>
<div class="revisar" id="revisar" role="dialog" aria-label="Revisar cumpleaños"></div>
<nav class="dock"><div class="in glass-strong">
${dock('hoy', 'hoy', 'Hoy')}
${dock('pendientes', 'pendientes', 'Pendientes', '<b id="badge" style="display:none"></b>')}
<div class="fab-z"><span class="fab-tip" id="fabtip">Anotar algo o preguntarme</span><button class="fab brand" aria-label="Anotar algo o preguntarme"><svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONOS.mas}</svg></button></div>
${dock('chats', 'responder', 'Chats')}
${dock('cumples', 'cumples', 'Cumples')}
</div></nav>
<script>(${cliente.toString()})(${JSON.stringify(ICONOS)});</script></body></html>`;
}

// Service worker: recibe las notificaciones Web Push y, al tocarlas, abre la
// app instalada (en el iPhone, una notificación de ntfy abre Safari; esta no).
const SERVICE_WORKER = `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { titulo: e.data ? e.data.text() : 'BotWP' }; }
  e.waitUntil(self.registration.showNotification(d.titulo || 'BotWP', { body: d.cuerpo || '', icon: '/icono.png', badge: '/icono.png', tag: d.tag || undefined, data: { url: d.url || '/app' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/app';
  e.waitUntil((async () => {
    if (/^https?:/.test(url) && !url.startsWith(self.location.origin)) return self.clients.openWindow(url);
    const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const v of ventanas) { if ('focus' in v) { await v.focus(); if ('navigate' in v) return v.navigate(url); return; } }
    return self.clients.openWindow(url);
  })());
});`;

module.exports = { paginaApp, manifiesto, ICONO_PNG, cliente, SERVICE_WORKER };
