import React, { useState, useMemo } from "react";
import {
  ComposedChart, Bar, Line, Area, AreaChart, XAxis, YAxis,
  CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine
} from "recharts";

// ---------------------------------------------------------------------------
// THE PET PENSION: IAMS US TRIAL: COHORT SENSITIVITY MODEL
// Primary value lever: IAMS retention + share-of-wallet uplift.
// Secondary lever: Banfield recirculation (cost-to-serve vs attach margin).
// All defaults are either SOURCED (from researched market data) or INTERNAL
// (placeholder to be replaced with Mars's own figures). No fabricated absolutes.
// ---------------------------------------------------------------------------

const C = {
  ink: "#0c1110",
  panel: "#141b19",
  panel2: "#101615",
  hair: "#26302d",
  text: "#e8efe9",
  dim: "#8aa094",
  faint: "#5c6f67",
  green: "#5fbf8e",     // PRIMARY: IAMS Dog / retention & wallet
  greenDk: "#2f6b4e",
  amber: "#e0a458",     // SECONDARY: IAMS Cat / Banfield recirculation
  amberDk: "#8a5f28",
  red: "#d97a6c",
};

const fmtM = (x) => {
  const a = Math.abs(x);
  const s = x < 0 ? "-" : "";
  if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(0)}k`;
  return `${s}$${a.toFixed(0)}`;
};
const fmtPct = (x, d = 1) => `${x.toFixed(d)}%`;

// ----------------------------- MODEL --------------------------------------
function computeModel(p) {
  const H = p.horizon;
  const years = [];

  // Tiered effective earn rate
  const effEarn =
    p.baseEarn +
    p.tCheckBonus * (p.tCheckAdopt / 100) +
    p.tDietBonus * (p.tDietAdopt / 100) +
    p.tActBonus * (p.tActAdopt / 100);

  const enrolledRet = Math.min(98, p.baseRet + p.retUplift);

  // Senior-weighted redemption schedule (back-loaded; ~nothing in yrs 1-2)
  const w = [];
  let wSum = 0;
  for (let t = 1; t <= H; t++) {
    const ww = Math.pow(Math.max(0, t - 2), 1.6);
    w.push(ww);
    wSum += ww;
  }

  // First pass: issuance per year (needs active households + spend)
  const issued = [];
  let totalIssued = 0;
  for (let t = 1; t <= H; t++) {
    const activeEnr = p.cohort * Math.pow(enrolledRet / 100, t - 1);
    const spendEnr =
      p.spend * (1 + p.sowUplift / 100) * Math.pow(1 + p.foodInf / 100, t - 1);
    const iss = activeEnr * spendEnr * (effEarn / 100);
    issued.push(iss);
    totalIssued += iss;
  }
  const totalRedeemable = totalIssued * (p.redemption / 100);

  let liability = 0;
  let cumNet = 0;
  let cumNPV = 0;
  let peakLiab = 0;
  let peakLiabYr = 0;
  let paybackYr = null;

  let primaryNPV = 0;
  let recircNPV = 0;

  for (let t = 1; t <= H; t++) {
    const disc = Math.pow(1 + p.discount / 100, t);

    // Active households: enrolled vs no-pension counterfactual
    const activeEnr = p.cohort * Math.pow(enrolledRet / 100, t - 1);
    const activeCf = p.cohort * Math.pow(p.baseRet / 100, t - 1);

    const spendEnr =
      p.spend * (1 + p.sowUplift / 100) * Math.pow(1 + p.foodInf / 100, t - 1);
    const spendCf = p.spend * Math.pow(1 + p.foodInf / 100, t - 1);

    // PRIMARY: incremental IAMS gross margin vs counterfactual
    const primaryGM =
      (activeEnr * spendEnr - activeCf * spendCf) * (p.gm / 100);

    // Issuance & redemption
    const iss = issued[t - 1];
    liability += iss;
    const red = wSum > 0 ? totalRedeemable * (w[t - 1] / wSum) : 0;
    liability -= red;
    if (liability > peakLiab) { peakLiab = liability; peakLiabYr = t; }

    // SECONDARY: Banfield recirculation. Cost-to-serve inflates with vet costs;
    // attach margin offsets it. Net effect can be a gain if attach > cost.
    const vetInfl = Math.pow(1 + p.vetInf / 100, t - 1);
    const netRedeemEffect =
      red * ((p.attach / 100) - (p.costServe / 100) * vetInfl);

    // Costs
    let costs = p.runCost * 1e6; // annual run cost
    if (t === 1) {
      costs += p.platform * 1e6;          // one-time build
      costs += p.cohort * p.cac;          // acquire trial cohort upfront
    }

    const net = primaryGM + netRedeemEffect - costs;
    cumNet += net;
    const npv = net / disc;
    cumNPV += npv;
    primaryNPV += primaryGM / disc;
    recircNPV += netRedeemEffect / disc;

    if (paybackYr === null && cumNPV >= 0) paybackYr = t;

    years.push({
      year: t,
      primaryGM,
      netRedeemEffect,
      net,
      cumNPV,
      liability: Math.max(0, liability),
      redeemed: red,
      issued: iss,
      activeEnr,
      activeCf,
    });
  }

  const breakageCushion = totalIssued * (1 - p.redemption / 100);
  const effCostPer$ = (p.costServe / 100) - (p.attach / 100); // <0 => net gain
  const retainedDelta =
    p.cohort * Math.pow(enrolledRet / 100, H - 1) -
    p.cohort * Math.pow(p.baseRet / 100, H - 1);

  return {
    years, effEarn, enrolledRet, totalIssued, totalRedeemable,
    breakageCushion, effCostPer$, peakLiab, peakLiabYr,
    paybackYr, cumNPV, primaryNPV, recircNPV, retainedDelta,
  };
}

// --------------------------- UI PRIMITIVES ---------------------------------
function Slider({ label, tag, value, set, min, max, step, suffix, accent }) {
  const tagColor = tag === "SOURCED" ? C.green : C.amber;
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 5 }}>
        <span style={{ fontSize: 12, color: C.dim, letterSpacing: 0.2 }}>
          {label}
          <span style={{
            fontSize: 8.5, fontWeight: 700, letterSpacing: 1, marginLeft: 7,
            color: tagColor, border: `1px solid ${tagColor}44`, borderRadius: 3,
            padding: "1px 4px", verticalAlign: "middle", opacity: 0.85,
          }}>{tag}</span>
        </span>
        <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 13, color: C.text, fontWeight: 600 }}>
          {value % 1 === 0 ? value : value.toFixed(step < 1 ? 1 : 0)}{suffix}
        </span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => set(parseFloat(e.target.value))}
        style={{ width: "100%", accentColor: accent || C.green, height: 3, cursor: "pointer" }} />
    </div>
  );
}

function Section({ title, accent, sub, children }) {
  return (
    <div style={{
      background: C.panel2, border: `1px solid ${C.hair}`, borderRadius: 10,
      padding: "16px 18px", borderTop: `2px solid ${accent}`,
    }}>
      <div style={{ fontFamily: "'Fraunces', serif", fontSize: 15, color: C.text, marginBottom: 2 }}>{title}</div>
      {sub && <div style={{ fontSize: 10.5, color: C.faint, marginBottom: 14, letterSpacing: 0.3 }}>{sub}</div>}
      {children}
    </div>
  );
}

function KPI({ label, value, accent, note }) {
  return (
    <div style={{
      background: C.panel, border: `1px solid ${C.hair}`, borderRadius: 10,
      padding: "16px 18px", flex: 1, minWidth: 150,
    }}>
      <div style={{ fontSize: 10.5, color: C.dim, letterSpacing: 0.6, textTransform: "uppercase", marginBottom: 8 }}>{label}</div>
      <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 26, color: accent || C.text, fontWeight: 600, lineHeight: 1 }}>{value}</div>
      {note && <div style={{ fontSize: 10.5, color: C.faint, marginTop: 7 }}>{note}</div>}
    </div>
  );
}

// ========================= EXECUTIVE SUMMARY (TAB 1) =======================
function StatBig({ num, label, src }) {
  return (
    <div style={{ flex: 1, minWidth: 140 }}>
      <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 38, fontWeight: 600, color: C.amber, lineHeight: 1 }}>{num}</div>
      <div style={{ fontSize: 12, color: C.dim, marginTop: 8, lineHeight: 1.45 }}>{label}</div>
      {src && <div style={{ fontSize: 10, color: C.faint, marginTop: 6, fontStyle: "italic" }}>{src}</div>}
    </div>
  );
}

function Eyebrow({ children, color }) {
  return <div style={{ fontSize: 11, letterSpacing: 3, color: color || C.green, fontWeight: 600, marginBottom: 14, textTransform: "uppercase" }}>{children}</div>;
}

function LoopDiagram() {
  const steps = [
    { n: "01", t: "Buy IAMS", d: "The food you already purchase, anywhere it's sold." },
    { n: "02", t: "The pension grows", d: "Every bag sets points aside, automatically." },
    { n: "03", t: "Your pet ages", d: "When care turns costly, the fund is already waiting." },
    { n: "04", t: "Redeem for care", d: "At Mars' own vet network and specialist diets." },
  ];
  return (
    <div>
      <div style={{ display: "flex", alignItems: "stretch", gap: 8 }}>
        {steps.map((s, i) => (
          <React.Fragment key={s.n}>
            <div style={{ flex: 1, background: C.panel, border: `1px solid ${C.hair}`, borderRadius: 10, padding: "14px 14px", borderTop: `2px solid ${i === 3 ? C.amber : C.green}` }}>
              <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, color: i === 3 ? C.amber : C.green, marginBottom: 8 }}>{s.n}</div>
              <div style={{ fontFamily: "'Fraunces', serif", fontSize: 16, color: C.text, marginBottom: 6 }}>{s.t}</div>
              <div style={{ fontSize: 11.5, color: C.dim, lineHeight: 1.5 }}>{s.d}</div>
            </div>
            {i < 3 && <div style={{ alignSelf: "center", color: C.faint, fontSize: 18 }}>→</div>}
          </React.Fragment>
        ))}
      </div>
      <svg viewBox="0 0 1000 74" width="100%" height="74" style={{ marginTop: 4 }}>
        <defs>
          <marker id="ah" markerWidth="9" markerHeight="9" refX="6" refY="3" orient="auto">
            <path d="M0,0 L6,3 L0,6 Z" fill={C.amber} />
          </marker>
        </defs>
        <path d="M 958 10 C 980 64, 20 64, 42 18" stroke={C.amber} strokeWidth="1.6" strokeDasharray="5 4" fill="none" markerEnd="url(#ah)" opacity="0.9" />
        <text x="500" y="58" textAnchor="middle" fill={C.amber} style={{ fontFamily: "Inter, sans-serif", fontSize: 12.5, fontWeight: 600 }}>
          Redemption doesn't leak value. It recirculates as Mars revenue, which funds the loop.
        </text>
      </svg>
    </div>
  );
}

function JourneyDiagram() {
  const stages = [
    { t: "EARN", c: C.green, items: ["Mars DTC &amp; Autoship", "Amazon · Chewy account-link", "On-pack QR at grocery / PetSmart"], note: "everywhere IAMS is bought" },
    { t: "ACCRUE", c: C.green, items: ["One wallet per pet", "A living pension statement", "Projected fund at age 7 &amp; beyond"], note: "watch it grow" },
    { t: "REDEEM", c: C.amber, items: ["Banfield · VCA · BluePearl", "Royal Canin / IAMS vet diets", "Senior &amp; wellness top-ups"], note: "Banfield sits inside PetSmart" },
  ];
  return (
    <div style={{ display: "flex", alignItems: "stretch", gap: 10 }}>
      {stages.map((s, i) => (
        <React.Fragment key={s.t}>
          <div style={{ flex: 1, background: C.panel2, border: `1px solid ${C.hair}`, borderRadius: 10, padding: "16px 16px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: s.c, display: "inline-block" }} />
              <span style={{ fontSize: 12, letterSpacing: 2, color: s.c, fontWeight: 700 }}>{s.t}</span>
            </div>
            {s.items.map((it) => (
              <div key={it} style={{ fontSize: 12.5, color: C.text, marginBottom: 7, lineHeight: 1.4 }} dangerouslySetInnerHTML={{ __html: "· " + it }} />
            ))}
            <div style={{ fontSize: 10.5, color: C.faint, marginTop: 8, fontStyle: "italic" }} dangerouslySetInnerHTML={{ __html: s.note }} />
          </div>
          {i < 2 && <div style={{ alignSelf: "center", color: C.faint, fontSize: 20 }}>→</div>}
        </React.Fragment>
      ))}
    </div>
  );
}

function MktCard({ tag, title, body }) {
  return (
    <div style={{ background: C.panel, border: `1px solid ${C.hair}`, borderRadius: 10, padding: "16px 18px" }}>
      <div style={{ fontSize: 10, letterSpacing: 1.5, color: C.green, fontWeight: 700, marginBottom: 8 }}>{tag}</div>
      <div style={{ fontFamily: "'Fraunces', serif", fontSize: 16, color: C.text, marginBottom: 7 }}>{title}</div>
      <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.55 }} dangerouslySetInnerHTML={{ __html: body }} />
    </div>
  );
}

function ExecSummary({ onSeeModel }) {
  const wrap = { maxWidth: 1000, margin: "0 auto", padding: "0 8px" };
  const block = { marginBottom: 46 };
  return (
    <div style={{ padding: "34px 24px 56px", color: C.text, fontFamily: "'Inter', sans-serif" }}>
      <div style={wrap}>

        {/* Hero */}
        <div style={{ ...block, borderBottom: `1px solid ${C.hair}`, paddingBottom: 38 }}>
          <Eyebrow>For the CMO · Mars Petcare · Confidential</Eyebrow>
          <div style={{ fontFamily: "'Fraunces', serif", fontSize: 46, fontWeight: 500, lineHeight: 1.08, letterSpacing: -0.5, marginBottom: 20 }}>
            What if every bowl of food<br />was also a pension?
          </div>
          <div style={{ fontSize: 16, color: C.dim, lineHeight: 1.6, maxWidth: 760 }}>
            A pet pension from IAMS. Every purchase quietly sets points aside for your pet's healthcare in old age, redeemable when it matters most across the largest veterinary network on earth. The food you already buy, caring for them twice.
          </div>
          <div style={{ display: "inline-block", marginTop: 24, border: `1px solid ${C.green}55`, color: C.green, borderRadius: 30, padding: "9px 18px", fontFamily: "'Fraunces', serif", fontSize: 16, fontStyle: "italic" }}>
            “Walking the Healthy for Life walk”
          </div>
        </div>

        {/* The truth */}
        <div style={block}>
          <Eyebrow color={C.amber}>The truth we're solving</Eyebrow>
          <div style={{ fontFamily: "'Fraunces', serif", fontSize: 26, lineHeight: 1.3, marginBottom: 16, maxWidth: 800 }}>
            People love their pets like family. Almost none are ready for what their old age costs.
          </div>
          <div style={{ fontSize: 14, color: C.dim, lineHeight: 1.6, maxWidth: 760, marginBottom: 28 }}>
            No one opens a savings account for a puppy. Insurance feels like betting against your own dog. So the cost of the senior years arrives as a shock, and as guilt. A pension does the saving for them, out of a purchase they already make, without ever asking them to decide to save.
          </div>
          <div style={{ display: "flex", gap: 20, flexWrap: "wrap", background: C.panel2, border: `1px solid ${C.hair}`, borderRadius: 12, padding: "22px 24px" }}>
            <StatBig num="8 in 10" label="US owners underestimate the lifetime cost of care" src="Synchrony 2025 Pet Lifetime of Care Study" />
            <StatBig num="1 in 5" label="have any savings or insurance set aside for it" src="Synchrony 2025 Pet Lifetime of Care Study" />
            <StatBig num="$60,602" label="top-end lifetime cost of a US dog, and rising" src="Synchrony 2025 Pet Lifetime of Care Study" />
            <StatBig num="5.3 vs 1.4%" label="vet-cost inflation now outpaces food, every year" src="US Bureau of Labor Statistics, Feb 2026" />
          </div>
        </div>

        {/* The idea */}
        <div style={block}>
          <Eyebrow>The idea</Eyebrow>
          <div style={{ fontSize: 18, color: C.text, lineHeight: 1.6, maxWidth: 820 }}>
            Turn the most loving, repeated act of ownership, feeding them, into a fund for the care they'll need when they're old. No new product to sign up for. No willpower required. It simply accrues, bag after bag, until the day it's needed.
          </div>
        </div>

        {/* The loop / moat */}
        <div style={block}>
          <Eyebrow color={C.amber}>Why only Mars can promise this</Eyebrow>
          <LoopDiagram />
          <div style={{ fontSize: 14, color: C.dim, lineHeight: 1.6, maxWidth: 820, marginTop: 18 }}>
            Anyone can run a points scheme. Only Mars owns the food, the fund, and the <b style={{ color: C.text }}>3,000 veterinary hospitals</b> (25 million visits a year) that pay it out. When a customer redeems, the value flows straight back into Mars' own clinics and diets. That is the rare loyalty programme where high redemption is good news, not a cost to be minimised.
          </div>
        </div>

        {/* Journey */}
        <div style={block}>
          <Eyebrow>How it feels</Eyebrow>
          <div style={{ fontSize: 15, color: C.text, lineHeight: 1.55, marginBottom: 18, maxWidth: 760 }}>
            Not a plastic card in a drawer. A living pension statement, in an app, for someone you love.
          </div>
          <JourneyDiagram />
        </div>

        {/* Why now */}
        <div style={block}>
          <Eyebrow color={C.amber}>Why now</Eyebrow>
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
            {[
              ["Costs are biting", "US vet spending has jumped roughly 111% since 2018; UK bills have doubled in a decade. Fear of the bill is now mainstream."],
              ["Pets are family", "Humanisation has made owners willing to invest in lifelong wellbeing, not just food."],
              ["Subscription is proven", "Recurring pet commerce works at scale: 83% of Chewy's sales now run on autoship. The habit a pension needs already exists."],
            ].map(([h, b]) => (
              <div key={h} style={{ flex: 1, minWidth: 230, background: C.panel, border: `1px solid ${C.hair}`, borderRadius: 10, padding: "16px 18px" }}>
                <div style={{ fontFamily: "'Fraunces', serif", fontSize: 16, marginBottom: 7 }}>{h}</div>
                <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.55 }}>{b}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Marketing approach */}
        <div style={block}>
          <Eyebrow>The marketing approach</Eyebrow>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
            <MktCard tag="POSITIONING" title="From nutrition to lifelong guardian"
              body="Move IAMS from premium nutrition to the brand that looks after a pet's whole life, including the part owners are most afraid of. The fund is the proof, not the slogan." />
            <MktCard tag="THE LAUNCH" title="A film about growing old together"
              body="A pet ageing beside its owner. Everyday feeding, intercut with the future care it quietly funded. The reveal: you were saving all along. Endline: <i>Walking the Healthy for Life walk</i>" />
            <MktCard tag="THE STATEMENT IS THE MEDIA" title="A touchpoint people actually open"
              body="Most loyalty is forgettable. A growing fund for someone you love is something you check. The monthly pension statement becomes our richest owned, recurring channel, and a natural home for preventive-care nudges." />
            <MktCard tag="EARN VIA PARTNERS" title="Co-branded, not disintermediated"
              body="Earn through Amazon Subscribe &amp; Save and Chewy Autoship from day one. They gain a stickier, higher-value basket; Mars owns the pet relationship and the redemption network they can't match." />
          </div>
          <div style={{ background: C.panel2, border: `1px solid ${C.hair}`, borderRadius: 10, padding: "16px 18px", marginTop: 14, fontSize: 13, color: C.dim, lineHeight: 1.55 }}>
            <b style={{ color: C.green }}>Phase it.</b> IAMS US first, with dog (green) and cat (orange) run as distinct sub-brand streams under one wallet. Prove retention and share-of-wallet on a single cohort, then extend the fund across the wider Mars Petcare portfolio.
          </div>
        </div>

        {/* Business case + CTA */}
        <div style={{ background: `linear-gradient(135deg, ${C.panel} 0%, ${C.panel2} 100%)`, border: `1px solid ${C.hair}`, borderRadius: 12, padding: "26px 28px" }}>
          <Eyebrow color={C.amber}>The business case, in one breath</Eyebrow>
          <div style={{ fontSize: 16, color: C.text, lineHeight: 1.6, maxWidth: 820, marginBottom: 20 }}>
            <b style={{ color: C.green }}>Primary return:</b> enrolled households churn less and consolidate more spend onto IAMS. <b style={{ color: C.amber }}>Secondary return:</b> redemptions recirculate into Mars' own clinics and therapeutic diets. It is a patient, private-company J-curve: the middle years build a float, the senior years pay it back. The full sensitivity model lives next door.
          </div>
          <button onClick={onSeeModel} style={{
            background: C.green, color: C.ink, border: "none", borderRadius: 8, padding: "12px 22px",
            fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "'Inter', sans-serif",
          }}>Open the financial model →</button>
        </div>

      </div>
    </div>
  );
}

// ============================ PASSWORD GATE ================================
function PasswordGate({ onUnlock }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState(false);
  const submit = () => {
    if (pw.trim().toLowerCase() === "petpension") onUnlock();
    else { setErr(true); setPw(""); }
  };
  return (
    <div style={{ background: C.ink, minHeight: "100%", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, fontFamily: "'Inter', sans-serif" }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600&family=IBM+Plex+Mono:wght@400;500;600&family=Inter:wght@400;500;600&display=swap');`}</style>
      <div style={{ width: 380, maxWidth: "100%", textAlign: "center" }}>
        <div style={{ fontSize: 11, letterSpacing: 3, color: C.green, fontWeight: 600, marginBottom: 14 }}>HEALTHY FOR LIFE · MARS PETCARE</div>
        <div style={{ fontFamily: "'Fraunces', serif", fontSize: 38, fontWeight: 500, marginBottom: 10, color: C.text }}>The Pet Pension</div>
        <div style={{ fontSize: 13, color: C.dim, marginBottom: 28 }}>Confidential strategy preview. Enter the access password to continue.</div>
        <input
          type="password" value={pw} autoFocus
          onChange={(e) => { setPw(e.target.value); setErr(false); }}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          placeholder="Password"
          style={{
            width: "100%", boxSizing: "border-box", background: C.panel, border: `1px solid ${err ? C.red : C.hair}`,
            borderRadius: 8, padding: "12px 14px", color: C.text, fontSize: 14, fontFamily: "'IBM Plex Mono', monospace",
            outline: "none", marginBottom: 12, textAlign: "center", letterSpacing: 2,
          }}
        />
        <button onClick={submit} style={{
          width: "100%", background: C.green, color: C.ink, border: "none", borderRadius: 8, padding: "12px",
          fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "'Inter', sans-serif",
        }}>Unlock</button>
        {err && <div style={{ color: C.red, fontSize: 12, marginTop: 12 }}>Incorrect password.</div>}
      </div>
    </div>
  );
}

// ================================ APP =====================================
export default function App() {
  const [unlocked, setUnlocked] = useState(false);
  const [tab, setTab] = useState(0);

  if (!unlocked) return <PasswordGate onUnlock={() => setUnlocked(true)} />;

  const TabBtn = ({ i, n, label }) => (
    <button onClick={() => setTab(i)} style={{
      background: "none", border: "none", cursor: "pointer", padding: "6px 2px",
      fontFamily: "'Inter', sans-serif", fontSize: 13, fontWeight: 600,
      color: tab === i ? C.text : C.faint, borderBottom: `2px solid ${tab === i ? C.green : "transparent"}`,
      display: "flex", alignItems: "baseline", gap: 7,
    }}>
      <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: tab === i ? C.green : C.faint }}>{n}</span>
      {label}
    </button>
  );

  return (
    <div style={{ background: C.ink, minHeight: "100%", fontFamily: "'Inter', sans-serif" }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600&family=IBM+Plex+Mono:wght@400;500;600&family=Inter:wght@400;500;600&display=swap');`}</style>
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "14px 24px", borderBottom: `1px solid ${C.hair}`, position: "sticky", top: 0,
        background: `${C.ink}f2`, backdropFilter: "blur(6px)", zIndex: 10, flexWrap: "wrap", gap: 12,
      }}>
        <div style={{ fontSize: 11, letterSpacing: 2.5, color: C.green, fontWeight: 600 }}>THE PET PENSION · IAMS US TRIAL</div>
        <div style={{ display: "flex", gap: 26 }}>
          <TabBtn i={0} n="01" label="The pitch" />
          <TabBtn i={1} n="02" label="The model" />
        </div>
      </div>
      {tab === 0 ? <ExecSummary onSeeModel={() => setTab(1)} /> : <ModelTab />}
    </div>
  );
}

// ------------------------------ MODEL TAB ----------------------------------
function ModelTab() {
  // Cohort & accrual
  const [cohort, setCohort] = useState(50000);
  const [spend, setSpend] = useState(720);
  const [baseEarn, setBaseEarn] = useState(3);
  const [tCheckBonus, setTCheckBonus] = useState(1.0);
  const [tCheckAdopt, setTCheckAdopt] = useState(45);
  const [tDietBonus, setTDietBonus] = useState(1.0);
  const [tDietAdopt, setTDietAdopt] = useState(25);
  const [tActBonus, setTActBonus] = useState(0.5);
  const [tActAdopt, setTActAdopt] = useState(35);
  // Retention & wallet (PRIMARY)
  const [baseRet, setBaseRet] = useState(70);
  const [retUplift, setRetUplift] = useState(10);
  const [sowUplift, setSowUplift] = useState(15);
  const [gm, setGm] = useState(45);
  // Redemption & liability
  const [redemption, setRedemption] = useState(70);
  const [cac, setCac] = useState(25);
  // Banfield recirculation (SECONDARY)
  const [costServe, setCostServe] = useState(60);
  const [attach, setAttach] = useState(30);
  // Costs & macro
  const [platform, setPlatform] = useState(8);
  const [runCost, setRunCost] = useState(2);
  const [vetInf, setVetInf] = useState(5.3);
  const [foodInf, setFoodInf] = useState(1.4);
  const [discount, setDiscount] = useState(9);
  const [horizon, setHorizon] = useState(12);

  const p = {
    cohort, spend, baseEarn, tCheckBonus, tCheckAdopt, tDietBonus, tDietAdopt,
    tActBonus, tActAdopt, baseRet, retUplift, sowUplift, gm, redemption, cac,
    costServe, attach, platform, runCost, vetInf, foodInf, discount, horizon,
  };
  const m = useMemo(() => computeModel(p), [JSON.stringify(p)]);

  const recircGain = m.effCostPer$ < 0;

  return (
    <div style={{
      background: C.ink, color: C.text, minHeight: "100%", padding: "26px 24px 40px",
      fontFamily: "'Inter', -apple-system, sans-serif",
    }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600&family=IBM+Plex+Mono:wght@400;500;600&family=Inter:wght@400;500;600&display=swap');
        input[type=range]{ -webkit-appearance:none; background:${C.hair}; border-radius:3px; }
        input[type=range]::-webkit-slider-thumb{ -webkit-appearance:none; width:13px; height:13px; border-radius:50%; background:${C.text}; cursor:pointer; border:2px solid ${C.ink}; }
        .rc-tt{ background:${C.panel}!important; border:1px solid ${C.hair}!important; border-radius:8px!important; }
      `}</style>

      {/* Header */}
      <div style={{ borderBottom: `1px solid ${C.hair}`, paddingBottom: 18, marginBottom: 22 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 12 }}>
          <div>
            <div style={{ fontSize: 11, letterSpacing: 3, color: C.green, fontWeight: 600, marginBottom: 6 }}>HEALTHY FOR LIFE · MARS PETCARE</div>
            <div style={{ fontFamily: "'Fraunces', serif", fontSize: 34, fontWeight: 500, lineHeight: 1 }}>The Pet Pension</div>
            <div style={{ fontSize: 13, color: C.dim, marginTop: 8 }}>IAMS US trial · single-cohort sensitivity model · primary lever = retention &amp; share-of-wallet</div>
          </div>
          <div style={{ display: "flex", gap: 14, fontSize: 10.5 }}>
            <span style={{ color: C.green }}>● SOURCED &nbsp;<span style={{ color: C.faint }}>researched anchor</span></span>
            <span style={{ color: C.amber }}>● INTERNAL &nbsp;<span style={{ color: C.faint }}>Mars placeholder, replace</span></span>
          </div>
        </div>
      </div>

      {/* KPI row */}
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
        <KPI label="Incremental IAMS GM (NPV)" accent={C.green} value={fmtM(m.primaryNPV)}
          note="primary lever · retention + share-of-wallet" />
        <KPI label="Net recirculation (NPV)" accent={m.recircNPV >= 0 ? C.amber : C.red} value={fmtM(m.recircNPV)}
          note="secondary lever · Banfield loop" />
        <KPI label="Programme NPV (cohort)" accent={m.cumNPV >= 0 ? C.text : C.red} value={fmtM(m.cumNPV)}
          note={`discounted @ ${discount}% over ${horizon}y`} />
        <KPI label="Payback" value={m.paybackYr ? `Yr ${m.paybackYr}` : `>${horizon}y`}
          note="cumulative NPV turns positive" />
        <KPI label="Peak deferred liability (float)" accent={C.dim} value={fmtM(m.peakLiab)}
          note={`peaks year ${m.peakLiabYr}`} />
      </div>

      {/* Secondary insight strip */}
      <div style={{
        background: recircGain ? `${C.amber}14` : C.panel, border: `1px solid ${recircGain ? C.amber + "55" : C.hair}`,
        borderRadius: 10, padding: "12px 18px", marginBottom: 22, display: "flex", gap: 26, flexWrap: "wrap", alignItems: "center",
      }}>
        <div>
          <span style={{ fontSize: 11, color: C.dim }}>Effective cost per $1 of points redeemed </span>
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 16, color: recircGain ? C.amber : C.text, fontWeight: 600 }}>
            ${m.effCostPer$.toFixed(2)}
          </span>
          <span style={{ fontSize: 11, color: recircGain ? C.amber : C.faint, marginLeft: 8 }}>
            {recircGain ? "→ redemption is NET POSITIVE for Mars" : "→ redemption is a net cost (raise attach or lower cost-to-serve)"}
          </span>
        </div>
        <div style={{ borderLeft: `1px solid ${C.hair}`, paddingLeft: 26 }}>
          <span style={{ fontSize: 11, color: C.dim }}>Blended tiered earn rate </span>
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 16, color: C.green, fontWeight: 600 }}>{fmtPct(m.effEarn)}</span>
        </div>
        <div style={{ borderLeft: `1px solid ${C.hair}`, paddingLeft: 26 }}>
          <span style={{ fontSize: 11, color: C.dim }}>Households retained vs no-pension (yr {horizon}) </span>
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 16, color: C.green, fontWeight: 600 }}>
            +{Math.round(m.retainedDelta).toLocaleString()}
          </span>
        </div>
      </div>

      {/* Charts */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 26 }}>
        <div style={{ background: C.panel, border: `1px solid ${C.hair}`, borderRadius: 10, padding: "16px 14px 8px" }}>
          <div style={{ fontFamily: "'Fraunces', serif", fontSize: 14, marginBottom: 2, paddingLeft: 6 }}>The J-curve</div>
          <div style={{ fontSize: 10.5, color: C.faint, paddingLeft: 6, marginBottom: 10 }}>annual net (bars) + cumulative NPV (line). The dip is the accrual phase; recovery is the senior-care ramp.</div>
          <ResponsiveContainer width="100%" height={230}>
            <ComposedChart data={m.years} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid stroke={C.hair} strokeDasharray="2 4" vertical={false} />
              <XAxis dataKey="year" stroke={C.faint} tick={{ fontSize: 10 }} />
              <YAxis stroke={C.faint} tick={{ fontSize: 10 }} tickFormatter={fmtM} width={52} />
              <Tooltip wrapperClassName="rc-tt" formatter={(v, n) => [fmtM(v), n === "net" ? "Annual net" : "Cumulative NPV"]}
                labelFormatter={(l) => `Year ${l}`} contentStyle={{ background: C.panel, border: `1px solid ${C.hair}`, borderRadius: 8, fontSize: 12 }} />
              <ReferenceLine y={0} stroke={C.faint} />
              <Bar dataKey="net" fill={C.greenDk} opacity={0.85} radius={[2, 2, 0, 0]} />
              <Line dataKey="cumNPV" stroke={C.green} strokeWidth={2.4} dot={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        <div style={{ background: C.panel, border: `1px solid ${C.hair}`, borderRadius: 10, padding: "16px 14px 8px" }}>
          <div style={{ fontFamily: "'Fraunces', serif", fontSize: 14, marginBottom: 2, paddingLeft: 6 }}>The float</div>
          <div style={{ fontSize: 10.5, color: C.faint, paddingLeft: 6, marginBottom: 10 }}>deferred liability balance (area) vs annual redemptions (line). Level contributions, back-loaded payout.</div>
          <ResponsiveContainer width="100%" height={230}>
            <AreaChart data={m.years} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="liab" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={C.amber} stopOpacity={0.4} />
                  <stop offset="100%" stopColor={C.amber} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke={C.hair} strokeDasharray="2 4" vertical={false} />
              <XAxis dataKey="year" stroke={C.faint} tick={{ fontSize: 10 }} />
              <YAxis stroke={C.faint} tick={{ fontSize: 10 }} tickFormatter={fmtM} width={52} />
              <Tooltip formatter={(v, n) => [fmtM(v), n === "liability" ? "Float balance" : "Redeemed"]}
                labelFormatter={(l) => `Year ${l}`} contentStyle={{ background: C.panel, border: `1px solid ${C.hair}`, borderRadius: 8, fontSize: 12 }} />
              <Area dataKey="liability" stroke={C.amber} strokeWidth={2} fill="url(#liab)" />
              <Line dataKey="redeemed" stroke={C.text} strokeWidth={1.6} dot={false} strokeDasharray="4 3" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Inputs */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 14 }}>
        <Section title="Cohort &amp; tiered accrual" accent={C.green} sub="EARN: base rate plus preventive-behaviour bonuses">
          <Slider label="Trial cohort (households)" tag="INTERNAL" value={cohort} set={setCohort} min={5000} max={250000} step={5000} suffix="" accent={C.green} />
          <Slider label="Qualifying IAMS spend / hh / yr" tag="INTERNAL" value={spend} set={setSpend} min={200} max={1600} step={20} suffix="$" accent={C.green} />
          <Slider label="Base earn rate" tag="INTERNAL" value={baseEarn} set={setBaseEarn} min={1} max={6} step={0.5} suffix="%" accent={C.green} />
          <Slider label="Checkup-adherence bonus" tag="INTERNAL" value={tCheckBonus} set={setTCheckBonus} min={0} max={3} step={0.5} suffix="pp" accent={C.green} />
          <Slider label="…checkup tier adoption" tag="INTERNAL" value={tCheckAdopt} set={setTCheckAdopt} min={0} max={100} step={5} suffix="%" accent={C.green} />
          <Slider label="Therapeutic-diet bonus" tag="INTERNAL" value={tDietBonus} set={setTDietBonus} min={0} max={3} step={0.5} suffix="pp" accent={C.green} />
          <Slider label="…diet tier adoption" tag="INTERNAL" value={tDietAdopt} set={setTDietAdopt} min={0} max={100} step={5} suffix="%" accent={C.green} />
          <Slider label="Activity-target bonus" tag="INTERNAL" value={tActBonus} set={setTActBonus} min={0} max={2} step={0.5} suffix="pp" accent={C.green} />
          <Slider label="…activity tier adoption" tag="INTERNAL" value={tActAdopt} set={setTActAdopt} min={0} max={100} step={5} suffix="%" accent={C.green} />
        </Section>

        <Section title="Retention &amp; wallet" accent={C.green} sub="PRIMARY VALUE LEVER: vs a no-pension counterfactual">
          <Slider label="Base annual retention (no pension)" tag="INTERNAL" value={baseRet} set={setBaseRet} min={50} max={92} step={1} suffix="%" accent={C.green} />
          <Slider label="Retention uplift from pension" tag="INTERNAL" value={retUplift} set={setRetUplift} min={0} max={22} step={1} suffix="pp" accent={C.green} />
          <Slider label="Share-of-wallet uplift" tag="INTERNAL" value={sowUplift} set={setSowUplift} min={0} max={40} step={1} suffix="%" accent={C.green} />
          <Slider label="IAMS gross margin" tag="INTERNAL" value={gm} set={setGm} min={25} max={65} step={1} suffix="%" accent={C.green} />
          <div style={{ fontSize: 10.5, color: C.faint, marginTop: 6, lineHeight: 1.5 }}>
            Anchor: subscribed pet-buyers spend more per customer, buy more often &amp; churn less (Chewy Autoship = 83% of sales; member NSPAC ≈ $591).
          </div>
        </Section>

        <Section title="Redemption &amp; liability" accent={C.amber} sub="how much of issued value is ultimately claimed">
          <Slider label="Eventual redemption rate" tag="SOURCED" value={redemption} set={setRedemption} min={40} max={95} step={1} suffix="%" accent={C.amber} />
          <Slider label="Acquisition cost / household" tag="INTERNAL" value={cac} set={setCac} min={5} max={80} step={1} suffix="$" accent={C.amber} />
          <div style={{ fontSize: 10.5, color: C.faint, marginTop: 6, lineHeight: 1.5 }}>
            Anchor: typical loyalty redemption ≈ 67–69% (breakage 31–33%). A pension intends higher redemption; natural attrition (pet mortality, switching) is the only ethical "breakage". Breakage cushion (excluded from NPV): <b style={{ color: C.dim }}>{fmtM(m.breakageCushion)}</b>.
          </div>
        </Section>

        <Section title="Banfield recirculation" accent={C.amber} sub="SECONDARY LEVER: the two ratios that flip redemption from cost to gain">
          <Slider label="Cost-to-serve ratio" tag="INTERNAL" value={costServe} set={setCostServe} min={40} max={90} step={1} suffix="%" accent={C.amber} />
          <Slider label="Attach / incremental-margin ratio" tag="INTERNAL" value={attach} set={setAttach} min={0} max={60} step={1} suffix="%" accent={C.amber} />
          <div style={{ fontSize: 10.5, color: C.faint, marginTop: 6, lineHeight: 1.5 }}>
            When attach margin exceeds cost-to-serve, a redeemed point <b style={{ color: C.amber }}>makes</b> Mars money: footfall into owned clinics + therapeutic-diet attach. These are the two figures to extract from Banfield's P&amp;L first. Cost-to-serve inflates with vet costs over time.
          </div>
        </Section>

        <Section title="Costs &amp; macro" accent={C.green} sub="build, run, inflation, discounting, horizon">
          <Slider label="Platform build (one-time)" tag="INTERNAL" value={platform} set={setPlatform} min={2} max={40} step={1} suffix="$M" accent={C.green} />
          <Slider label="Annual run cost" tag="INTERNAL" value={runCost} set={setRunCost} min={0.5} max={12} step={0.5} suffix="$M" accent={C.green} />
          <Slider label="Vet-cost inflation" tag="SOURCED" value={vetInf} set={setVetInf} min={0} max={10} step={0.1} suffix="%" accent={C.amber} />
          <Slider label="Food inflation" tag="SOURCED" value={foodInf} set={setFoodInf} min={0} max={8} step={0.1} suffix="%" accent={C.green} />
          <Slider label="Discount rate" tag="INTERNAL" value={discount} set={setDiscount} min={4} max={15} step={0.5} suffix="%" accent={C.green} />
          <Slider label="Horizon" tag="INTERNAL" value={horizon} set={setHorizon} min={8} max={15} step={1} suffix="y" accent={C.green} />
        </Section>
      </div>

      {/* Footnotes */}
      <div style={{ marginTop: 26, borderTop: `1px solid ${C.hair}`, paddingTop: 16, fontSize: 11, color: C.faint, lineHeight: 1.7 }}>
        <b style={{ color: C.dim }}>How to read it.</b> The model tracks one IAMS enrolment cohort against a no-pension counterfactual. Primary value (green) is the incremental gross margin from enrolled households churning less and consolidating more spend. Secondary value (amber) is the net effect of redemptions flowing into Mars's own vet network. The float chart shows why the middle years look expensive: contributions accrue level while the senior-care liability is back-loaded.<br />
        <b style={{ color: C.dim }}>Sourced anchors:</b> vet inflation ≈ 5.3% vs food ≈ 1.4% (BLS, early 2026); redemption ≈ 67–69% typical (loyalty accounting); subscription spend/retention premium (Chewy FY25). <b style={{ color: C.dim }}>Internal placeholders</b> (cohort, spend, earn rates, retention, margin, CAC, build/run cost, cost-to-serve, attach) must be replaced with Mars figures. They are scaffolding, not forecasts. No absolute returns are asserted; this is a sensitivity instrument.
      </div>
    </div>
  );
}
