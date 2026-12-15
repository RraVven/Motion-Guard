const SUPABASE_URL = "https://lgqvkvvloiggcygvesvs.supabase.co";
const SUPABASE_KEY = "sb_publishable_fmYz2o4Asw-DCO6O5dkMxg_AymheGnq";
const TABEL = "log_keamanan";
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const state = {
  detected: false,
  lastAlarm: false,
  total: 0,
  lastDetection: "--:--",
  values: Array(24).fill(0) // 1 titik per jam
};
let lastSeen = null; // kapan ESP32 terakhir kirim data

const $ = (id) => document.getElementById(id);
const fmtTime = (iso) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

function updateSensorStatus(isDetected) {
  state.detected = isDetected;
  $("sensorBadge").classList.toggle("status-normal", !isDetected);
  $("sensorBadge").classList.toggle("status-detected", isDetected);
  $("badgeText").textContent = isDetected ? "MOTION DETECTED" : "NORMAL";
  $("sensorVisual").classList.toggle("detected", isDetected);
  $("sensorTitle").textContent = isDetected ? "Motion Detected!" : "No Motion Detected";
  $("sensorDescription").textContent = isDetected
    ? "Movement has been detected by the PIR sensor."
    : "PIR sensor is active and monitoring the area.";
}

function renderStats() {
  $("totalDetection").textContent = state.total;
  $("chartTotal").innerHTML = `${state.total} <small>events</small>`;
  $("lastDetection").textContent = state.lastDetection;
  drawChart();
}

function updateDeviceStatus() {
  const online = lastSeen && Date.now() - lastSeen < 70000; // heartbeat 30 detik
  const el = $("deviceStatus");
  el.textContent = online ? "Online" : "Offline";
  el.style.color = online ? "var(--green)" : "var(--red)";
}

// Proses 1 baris data dari Supabase
function handleRow(row) {
  const t = new Date(row.created_at);
  lastSeen = t;
  const alarm = row.alarm_aktif === true;

  // hitung 1 kejadian saat status berubah dari tidak ada gerakan -> ada gerakan
  if (alarm && !state.lastAlarm) {
    state.total++;
    state.values[t.getHours()]++;
    state.lastDetection = fmtTime(row.created_at);
  }
  state.lastAlarm = alarm;
}

async function loadToday() {
  const start = new Date();
  start.setHours(0, 0, 0, 0);

  const { data, error } = await sb
    .from(TABEL)
    .select("created_at, alarm_aktif")
    .gte("created_at", start.toISOString())
    .order("created_at", { ascending: true })
    .limit(1000);

  if (error) {
    console.error("Supabase error:", error);
    return;
  }

  data.forEach(handleRow);
  updateSensorStatus(state.lastAlarm && lastSeen && Date.now() - lastSeen < 10000);
  renderStats();
  updateDeviceStatus();
}

// Data baru masuk secara realtime
sb.channel("log-keamanan")
  .on("postgres_changes",
      { event: "INSERT", schema: "public", table: TABEL },
      (payload) => {
        handleRow(payload.new);
        updateSensorStatus(state.lastAlarm);
        if (state.lastAlarm) $("lastDetectionDate").textContent = "Just now · Sensor PIR";
        renderStats();
        updateDeviceStatus();
      })
  .subscribe();

function drawChart() {
  const canvas = $("activityChart");
  if (!canvas) return;

  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));

  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const width = rect.width;
  const height = rect.height;
  const pad = { top: 12, right: 8, bottom: 10, left: 8 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const max = Math.max(5, ...state.values) + 1;

  ctx.clearRect(0, 0, width, height);

  ctx.strokeStyle = "rgba(155, 190, 211, .13)";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 3; i++) {
    const y = pad.top + (plotH / 3) * i;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(width - pad.right, y);
    ctx.stroke();
  }

  const points = state.values.map((value, index) => ({
    x: pad.left + (plotW / (state.values.length - 1)) * index,
    y: pad.top + plotH - (value / max) * plotH
  }));

  const fill = ctx.createLinearGradient(0, pad.top, 0, height);
  fill.addColorStop(0, "rgba(64, 185, 237, .28)");
  fill.addColorStop(1, "rgba(64, 185, 237, 0)");
  ctx.beginPath();
  ctx.moveTo(points[0].x, height - pad.bottom);
  points.forEach((p) => ctx.lineTo(p.x, p.y));
  ctx.lineTo(points[points.length - 1].x, height - pad.bottom);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();

  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.strokeStyle = "#40b9ed";
  ctx.lineWidth = 2.5;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.stroke();

  const last = points[points.length - 1];
  ctx.beginPath();
  ctx.arc(last.x, last.y, 4, 0, Math.PI * 2);
  ctx.fillStyle = "#dff7ff";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(last.x, last.y, 8, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(64,185,237,.35)";
  ctx.lineWidth = 2;
  ctx.stroke();
}

function setCurrentDate() {
  $("currentDate").textContent = new Date().toLocaleDateString("en-GB", {
    day: "2-digit", month: "long", year: "numeric"
  });
}

window.addEventListener("resize", drawChart);
setInterval(updateDeviceStatus, 5000);
setCurrentDate();
drawChart();
loadToday();