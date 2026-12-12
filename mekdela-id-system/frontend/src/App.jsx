import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import {
  BadgeCheck,
  Bell,
  Camera,
  ChevronDown,
  CircleHelp,
  ClipboardCheck,
  CreditCard,
  Download,
  LayoutDashboard,
  LogOut,
  Menu,
  Printer,
  Search,
  Settings,
  Users,
  UserRoundCheck,
  X,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import api from "./services/api";
import FaceSearch from "./FaceSearch";
import { CustomRecordsPage, IdCategorySettings } from "./CustomRecords";

const AuthContext = createContext(null);
const DEFAULT_BRANDING = {
  universityName: "Mekdela Amba University",
  shortName: "MAU",
  logoDataUrl: null,
  websiteColor: "#1769aa",
  cardHeaderStartColor: "#1f73ba",
  cardHeaderEndColor: "#3993ce",
  cardTextColor: "#2d63a0",
  cardBackgroundColor: "#edf5fb",
  cardDesign: "classic",
};
const BrandingContext = createContext({
  branding: DEFAULT_BRANDING,
  setBranding: () => {},
});
const DEFAULT_PHOTO_SETTINGS = { zoom: 1, horizontal: 50, vertical: 50, brightness: 100 };
const MAX_PHOTO_SIZE = 2 * 1024 * 1024;
const MAX_BRAND_LOGO_SIZE = 1024 * 1024;
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const BRAND_LOGO_TYPES = ["image/jpeg", "image/png", "image/webp"];

function drawPortrait(context, image, width, height, settings) {
  const targetAspect = width / height;
  let cropWidth = image.width;
  let cropHeight = image.height;
  if (image.width / image.height > targetAspect) cropWidth = image.height * targetAspect;
  else cropHeight = image.width / targetAspect;

  cropWidth /= settings.zoom;
  cropHeight /= settings.zoom;
  const sourceX = (image.width - cropWidth) * (settings.horizontal / 100);
  const sourceY = (image.height - cropHeight) * (settings.vertical / 100);

  context.filter = "none";
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.filter = `brightness(${settings.brightness}%)`;
  context.drawImage(image, sourceX, sourceY, cropWidth, cropHeight, 0, 0, width, height);
  context.filter = "none";
}

async function createEditedPhoto(file, settings) {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 720;
    canvas.height = 900;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Your browser could not prepare the portrait editor.");
    drawPortrait(context, bitmap, canvas.width, canvas.height, settings);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
    if (!blob) throw new Error("Your browser could not export the edited portrait.");
    const baseName = file.name.replace(/\.[^.]+$/, "") || "portrait";
    return new File([blob], `${baseName}-edited.jpg`, { type: "image/jpeg" });
  } finally {
    bitmap.close();
  }
}

function PhotoEditor({ file, settings, onSettingsChange }) {
  const canvasRef = useRef(null);
  const [image, setImage] = useState(null);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    if (!file) {
      setImage(null);
      setLoadError("");
      return undefined;
    }

    let active = true;
    const objectUrl = URL.createObjectURL(file);
    const nextImage = new Image();
    nextImage.onload = () => {
      if (active) {
        setImage(nextImage);
        setLoadError("");
      }
    };
    nextImage.onerror = () => {
      if (active) setLoadError("This image could not be opened. Try another JPG, PNG, or WebP photo.");
    };
    nextImage.src = objectUrl;

    return () => {
      active = false;
      URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!image || !canvas) return;
    const context = canvas.getContext("2d");
    if (!context) {
      setLoadError("Your browser could not display the portrait preview.");
      return;
    }
    drawPortrait(context, image, canvas.width, canvas.height, settings);
  }, [image, settings]);

  if (!file) return null;
  const change = (key) => (event) => {
    onSettingsChange((current) => ({ ...current, [key]: Number(event.target.value) }));
  };

  return (
    <div className="photo-editor">
      <div className="photo-editor-preview">
        <canvas ref={canvasRef} width="240" height="300" role="img" aria-label="Cropped portrait preview" />
        <span>Card portrait preview</span>
      </div>
      <div className="photo-editor-controls">
        <label>Zoom <strong>{Math.round(settings.zoom * 100)}%</strong>
          <input type="range" min="100" max="250" step="1" value={settings.zoom * 100} onChange={(event) => onSettingsChange((current) => ({ ...current, zoom: Number(event.target.value) / 100 }))} />
        </label>
        <label>Horizontal crop <strong>{settings.horizontal}%</strong>
          <input type="range" min="0" max="100" value={settings.horizontal} onChange={change("horizontal")} />
        </label>
        <label>Vertical crop <strong>{settings.vertical}%</strong>
          <input type="range" min="0" max="100" value={settings.vertical} onChange={change("vertical")} />
        </label>
        <label>Brightness <strong>{settings.brightness}%</strong>
          <input type="range" min="50" max="150" value={settings.brightness} onChange={change("brightness")} />
        </label>
        <button className="photo-editor-reset" type="button" onClick={() => onSettingsChange(DEFAULT_PHOTO_SETTINGS)}>Reset edits</button>
        {loadError && <p className="photo-editor-error" role="alert">{loadError}</p>}
      </div>
    </div>
  );
}

const navigation = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/students", label: "Student Management", icon: Users },
  { to: "/staff", label: "Staff Management", icon: UserRoundCheck },
  { to: "/other-records", label: "Other ID Records", icon: Users },
  { to: "/cards", label: "ID Card Management", icon: CreditCard },
  { to: "/approvals", label: "Card Approval", icon: ClipboardCheck },
  { to: "/verify-card", label: "QR Verification", icon: BadgeCheck },
];

function Brand() {
  const { branding } = useContext(BrandingContext);
  return (
    <div className="brand">
      <div className="brand-mark"><img src={branding.logoDataUrl || "/mau-logo.png"} alt={`${branding.universityName} logo`} /></div>
      <div><strong>{branding.shortName}</strong><span title={branding.universityName}>{branding.universityName}</span></div>
    </div>
  );
}

function SignIn() {
  const auth = useContext(AuthContext);
  const [setup, setSetup] = useState(null);
  const [checkingSetup, setCheckingSetup] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const checkSetup = useCallback(async () => {
    setCheckingSetup(true);
    setError("");
    try {
      const { data } = await api.get("/auth/setup-status", { timeout: 8000 });
      setSetup(data);
    } catch {
      setError("Backend or database did not respond. Check that the backend is running, then retry.");
    } finally {
      setCheckingSetup(false);
    }
  }, []);

  useEffect(() => {
    checkSetup();
  }, [checkSetup]);

  async function submit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const form = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      if (!setup?.hasAdministrator) {
        const bootstrapSecret = String(form.secret || "")
          .trim()
          .replace(/^BOOTSTRAP_SECRET\s*=\s*/i, "")
          .replace(/^['"]|['"]$/g, "");
        await api.post("/auth/bootstrap", {
          secret: bootstrapSecret,
          firstName: form.firstName,
          lastName: form.lastName,
          email: form.email,
          password: form.password,
        });
      }
      const { data } = await api.post("/auth/login", {
        email: form.email,
        password: form.password,
      });
      window.localStorage.setItem("mau-session-token", data.token);
      auth.setUser(data.user);
    } catch (requestError) {
      setError(requestError.response?.data?.error || "Sign-in failed. Check your information and backend configuration.");
    } finally {
      setBusy(false);
    }
  }

  const isSetup = setup && !setup.hasAdministrator;
  return (
    <main className="auth-page">
      <section className="auth-panel">
        <Brand />
        <p className="eyebrow">{isSetup ? "Initial configuration" : "Secure staff access"}</p>
        <h1>{isSetup ? "Create administrator" : "Sign in"}</h1>
        <p className="auth-intro">
          {isSetup
            ? "Create the first administrator. Copy only the BOOTSTRAP_SECRET value from your local backend .env file, not from .env.example."
            : "Use your authorized university account to manage identity records and cards."}
        </p>
        {error && <div className="alert-banner" role="alert">{error}</div>}
        {!setup && checkingSetup && <p className="auth-intro">Checking database setup…</p>}
        {!setup && !checkingSetup && (
          <button className="secondary-button form-submit" type="button" onClick={checkSetup}>
            Retry database check
          </button>
        )}
        {isSetup && !setup.bootstrapConfigured && (
          <div className="alert-banner">Set BOOTSTRAP_SECRET in backend/.env, then restart the backend.</div>
        )}
        {setup && (
          <form className="form-grid auth-form" onSubmit={submit}>
            {isSetup && (
              <>
                <label>One-time bootstrap secret<input name="secret" type="password" autoComplete="off" required /></label>
                <label>First name<input name="firstName" required autoComplete="given-name" /></label>
                <label>Last name<input name="lastName" required autoComplete="family-name" /></label>
              </>
            )}
            <label>Email<input name="email" type="email" required autoComplete="username" /></label>
            <label>Password<input name="password" type="password" required minLength={isSetup ? 12 : 1} autoComplete={isSetup ? "new-password" : "current-password"} /></label>
            <button className="primary-button form-submit" type="submit" disabled={busy || (isSetup && !setup.bootstrapConfigured)}>
              {busy ? "Please wait…" : isSetup ? "Create administrator" : "Sign in"}
            </button>
          </form>
        )}
        <p className="demo-note">University identification demo system — not an official identity credential.</p>
      </section>
    </main>
  );
}

function Shell({ children }) {
  const auth = useContext(AuthContext);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  async function logout() {
    try {
      await api.post("/auth/logout");
    } catch (error) {
      console.error("Server logout request failed:", error);
    } finally {
      window.localStorage.removeItem("mau-session-token");
      Object.keys(window.sessionStorage)
        .filter((key) => key.startsWith("mau-card-token:"))
        .forEach((key) => window.sessionStorage.removeItem(key));
      auth.setUser(null);
    }
  }

  return (
    <div className="app-shell">
      <aside className={sidebarOpen ? "sidebar open" : "sidebar"}>
        <div className="sidebar-head">
          <Brand />
          <button className="icon-button sidebar-close" onClick={() => setSidebarOpen(false)} aria-label="Close menu"><X size={20} /></button>
        </div>
        <nav className="main-nav">
          {navigation.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) => (isActive ? "nav-item active" : "nav-item")}
            >
              <Icon size={19} /><span>{label}</span>
            </NavLink>
          ))}
          {auth.user?.roles?.some((role) => ["Super Administrator", "Registrar", "ID Card Officer"].includes(role)) && (
            <NavLink to="/face-search" className={({ isActive }) => (isActive ? "nav-item active" : "nav-item")}>
              <Camera size={19} /><span>Face & eye scan</span>
            </NavLink>
          )}
          <NavLink to="/reports" className={({ isActive }) => (isActive ? "nav-item active" : "nav-item")}>
            <ClipboardCheck size={19} /><span>Reports</span>
          </NavLink>
          {auth.user?.roles?.includes("Super Administrator") && (
            <NavLink to="/settings" className={({ isActive }) => (isActive ? "nav-item active" : "nav-item")}>
              <Settings size={19} /><span>System Settings</span>
            </NavLink>
          )}
        </nav>
        <button className="logout-button" onClick={logout}><LogOut size={19} /> Logout</button>
      </aside>
      {sidebarOpen && <button className="sidebar-backdrop" onClick={() => setSidebarOpen(false)} aria-label="Close navigation" />}
      <section className="workspace">
        <header className="topbar">
          <button className="icon-button menu-button" onClick={() => setSidebarOpen(true)} aria-label="Open menu"><Menu size={22} /></button>
          <div className="search-box"><Search size={18} /><input aria-label="Search" placeholder="Search students, staff or cards…" /></div>
          <div className="topbar-actions">
            <button className="icon-button notification-button" aria-label="Notifications"><Bell size={20} /><span /></button>
            <div className="profile-button">
              <div className="profile-avatar">{auth.user?.name?.slice(0, 1)?.toUpperCase() || "A"}</div>
              <div className="profile-copy"><strong>{auth.user?.name || "Administrator"}</strong><span>Authorized user</span></div>
              <ChevronDown size={16} />
            </div>
          </div>
        </header>
        <main className="page-content">{children}</main>
      </section>
    </div>
  );
}

function Dashboard() {
  const [stats, setStats] = useState(null);
  const [latestCard, setLatestCard] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([api.get("/reports/dashboard"), api.get("/cards")])
      .then(([statsResponse, cardsResponse]) => {
        setStats(statsResponse.data);
        setLatestCard(cardsResponse.data.records?.[0] || null);
      })
      .catch((requestError) => setError(requestError.response?.data?.error || "Dashboard data unavailable. Check database setup."));
  }, []);

  const metrics = [
    ["Registered students", stats?.students ?? "—", Users],
    ["Registered staff", stats?.staff ?? "—", UserRoundCheck],
    ["Issued cards", stats?.issuedCards ?? "—", CreditCard],
    ["Pending approvals", stats?.pendingCards ?? "—", ClipboardCheck],
  ];

  return (
    <>
      <div className="page-heading">
        <div><p className="eyebrow">Administration</p><h1>Dashboard</h1></div>
        <button className="primary-button" onClick={() => window.print()}><Printer size={18} /> Print report</button>
      </div>
      {error && <div className="alert-banner">{error}</div>}
      <section className="stat-grid">
        {metrics.map(([label, value, Icon], index) => (
          <article className="stat-card" key={label}>
            <div className={`stat-icon ${["student", "staff", "issued", "pending"][index]}`}><Icon size={22} /></div>
            <div><span>{label}</span><strong>{value}</strong></div>
          </article>
        ))}
      </section>
      <section className="dashboard-grid">
        <article className="panel">
          <div className="panel-heading"><div><p className="eyebrow">Overview</p><h2>Card status</h2></div></div>
          <div className="status-list">
            {[
              ["Issued", stats?.issuedCards ?? "—", "active"],
              ["Pending", stats?.pendingCards ?? "—", "pending"],
              ["Expired", stats?.expiredCards ?? "—", "expired"],
              ["Revoked", stats?.revokedCards ?? "—", "revoked"],
            ].map(([label, value, type]) => (
              <div className="status-row" key={label}><span><i className={type} />{label}</span><strong>{value}</strong></div>
            ))}
          </div>
        </article>
        <article className="panel card-preview-panel">
          <div className="panel-heading"><div><p className="eyebrow">Latest saved record</p><h2>Card preview</h2></div></div>
          {latestCard ? <CardFace card={latestCard} compact /> : <p className="empty-note">Register a student or staff member to preview their card.</p>}
        </article>
      </section>
    </>
  );
}

function Photo({ personId, compact = false }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let active = true;
    let objectUrl = "";
    if (!personId) return undefined;
    api.get(`/people/${personId}/photo`, { responseType: "blob" })
      .then(({ data }) => {
        if (active) {
          objectUrl = URL.createObjectURL(data);
          setUrl(objectUrl);
        }
      })
      .catch(() => setUrl(""));
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [personId]);

  return url
    ? <img className="id-photo" src={url} alt="Cardholder portrait" />
    : <div className={`portrait-placeholder ${compact ? "small" : ""}`}><span>PHOTO</span><Users size={compact ? 30 : 48} /></div>;
}

function CardFace({ card, compact = false, token = "", brandingOverride }) {
  const { branding: savedBranding } = useContext(BrandingContext);
  const branding = brandingOverride || savedBranding;
  const cardColors = {
    "--card-header-start": branding.cardHeaderStartColor || "#1f73ba",
    "--card-header-end": branding.cardHeaderEndColor || "#3993ce",
    "--card-text": branding.cardTextColor || "#2d63a0",
    "--card-background": branding.cardBackgroundColor || "#edf5fb",
  };
  const verificationBase = (import.meta.env.VITE_PUBLIC_VERIFY_URL || `${window.location.origin}/verify`).replace(/\/+$/, "");
  const verificationUrl = token ? `${verificationBase}/${token}` : "";
  const expiry = card.expirationDate ? String(card.expirationDate).slice(0, 10) : "—";
  return (
    <div className={`id-card design-${branding.cardDesign || "classic"} ${compact ? "compact" : ""}`} style={cardColors}>
      <div className="id-card-header">
        <img className="id-emblem" src={branding.logoDataUrl || "/mau-logo.png"} alt={`${branding.universityName} logo`} />
        <div><strong>{branding.universityName}</strong><span>{branding.shortName}</span></div>
      </div>
      <div className="id-card-body">
        <div className="student-photo"><Photo personId={card.personId} compact={compact} /></div>
        <div className="id-details">
          <div><small>{card.cardType || "University"} ID</small><strong>{card.identificationNumber || "—"}</strong></div>
          <div><small>Full name</small><strong>{card.name || "—"}</strong></div>
          <div><small>Card type</small><strong>{card.cardType || "—"}</strong></div>
          <div><small>Department / title</small><strong>{card.department || card.jobTitle || "—"}</strong></div>
          <div><small>College / office</small><strong>{card.college || card.officeName || "—"}</strong></div>
        </div>
      </div>
      <div className="id-card-footer">
        {verificationUrl
          ? <QRCodeSVG value={verificationUrl} size={compact ? 52 : 68} level="H" />
          : <div className="qr-placeholder">QR created after card issue</div>}
        <div className="signature"><span>Authorized signature</span></div>
        <div className="card-expiration">Expires<br /><strong>{expiry}</strong></div>
      </div>
      <div className="card-demo-watermark">DEMONSTRATION TEMPLATE — NOT OFFICIAL</div>
    </div>
  );
}

function CardBack({ card }) {
  const { branding } = useContext(BrandingContext);
  return (
    <div className={`id-card back design-${branding.cardDesign || "classic"}`}>
      <div className="back-header">ማሳሰቢያ / Reminder</div>
      <div className="back-content">
        <ol>
          <li>Keep your ID with you at all times.</li>
          <li>If your ID is lost or damaged, you will be charged for a replacement.</li>
          <li>You must return your ID when you complete your studies or leave the university.</li>
          <li>Giving or lending your ID to anyone is prohibited.</li>
        </ol>
        <div className="validity">Valid until: {card.expirationDate ? String(card.expirationDate).slice(0, 10) : "—"}</div>
      </div>
      <div className="card-contact">Phone: 097654323</div>
      <div className="demo-back-label">DEMONSTRATION TEMPLATE</div>
    </div>
  );
}

function CardPreview({ card, token }) {
  const [face, setFace] = useState("front");
  const [rotation, setRotation] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [autoPaused, setAutoPaused] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const dragStart = useRef(null);
  const resumeAutoRotation = useRef(null);

  function faceForRotation(nextRotation) {
    const facing = Math.cos(nextRotation.x * Math.PI / 180) * Math.cos(nextRotation.y * Math.PI / 180);
    return facing < 0 ? "back" : "front";
  }

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = (event) => setPrefersReducedMotion(event.matches);
    preference.addEventListener("change", updatePreference);
    return () => preference.removeEventListener("change", updatePreference);
  }, []);

  useEffect(() => {
    if (dragging || autoPaused || prefersReducedMotion) return undefined;
    let frameId;
    let previousTime;
    const rotate = (time) => {
      if (previousTime !== undefined && time - previousTime >= 33) {
        const elapsed = Math.min(time - previousTime, 100);
        setRotation((current) => ({ ...current, y: current.y + elapsed * 0.015 }));
        previousTime = time;
      } else if (previousTime === undefined) {
        previousTime = time;
      }
      frameId = window.requestAnimationFrame(rotate);
    };
    frameId = window.requestAnimationFrame(rotate);
    return () => window.cancelAnimationFrame(frameId);
  }, [dragging, autoPaused, prefersReducedMotion]);

  useEffect(() => {
    setFace(faceForRotation(rotation));
  }, [rotation]);

  useEffect(() => () => {
    if (resumeAutoRotation.current) window.clearTimeout(resumeAutoRotation.current);
  }, []);

  function pauseAutoRotation() {
    setAutoPaused(true);
    if (resumeAutoRotation.current) window.clearTimeout(resumeAutoRotation.current);
    resumeAutoRotation.current = window.setTimeout(() => {
      resumeAutoRotation.current = null;
      setAutoPaused(false);
    }, 1400);
  }

  function showFace(nextFace) {
    const nextRotation = nextFace === "front" ? { x: 0, y: 0 } : { x: 0, y: 180 };
    pauseAutoRotation();
    setRotation(nextRotation);
    setFace(nextFace);
  }

  function startDrag(event) {
    if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStart.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      rotation,
    };
    setDragging(true);
  }

  function moveDrag(event) {
    const start = dragStart.current;
    if (!start || start.pointerId !== event.pointerId) return;
    const nextRotation = {
      x: start.rotation.x + (start.y - event.clientY) * 0.8,
      y: start.rotation.y + (event.clientX - start.x) * 0.8,
    };
    setRotation(nextRotation);
  }

  function finishDrag() {
    dragStart.current = null;
    setDragging(false);
  }

  function flipCard() {
    const nextRotation = { ...rotation, y: rotation.y + 180 };
    pauseAutoRotation();
    setRotation(nextRotation);
  }

  function resetView() {
    pauseAutoRotation();
    setRotation({ x: 0, y: 0 });
    setFace("front");
  }

  return (
    <div className="preview-wrap">
      <div className="preview-toolbar">
        <div className="face-toggle">
          <button className={face === "front" ? "selected" : ""} aria-pressed={face === "front"} onClick={() => showFace("front")}>Front</button>
          <button className={face === "back" ? "selected" : ""} aria-pressed={face === "back"} onClick={() => showFace("back")}>Back</button>
        </div>
        <div className="preview-view-actions">
          <button className="secondary-button" onClick={flipCard}>Flip 3D view</button>
          <button className="secondary-button" onClick={resetView}>Reset view</button>
        </div>
      </div>
      <div
        className={`card-3d-stage ${dragging ? "dragging" : ""}`}
        aria-label="Interactive ID card preview. Click and drag to rotate the card."
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onLostPointerCapture={finishDrag}
        onDragStart={(event) => event.preventDefault()}
      >
        <div
          className={`card-3d-flipper ${dragging ? "dragging" : ""} ${!dragging && !autoPaused && !prefersReducedMotion ? "auto-rotating" : ""}`}
          style={{ transform: `rotateX(${rotation.x}deg) rotateY(${rotation.y}deg)` }}
        >
          <div className="card-3d-front"><CardFace card={card} token={token} /></div>
          <div className="card-3d-back"><CardBack card={card} /></div>
          <span className="card-3d-edge left" aria-hidden="true" />
          <span className="card-3d-edge right" aria-hidden="true" />
          <span className="card-3d-edge top" aria-hidden="true" />
          <span className="card-3d-edge bottom" aria-hidden="true" />
        </div>
      </div>
      <p className="card-rotate-hint">The card rotates automatically. Drag to control it, or use the view buttons.</p>
    </div>
  );
}

function RecordsPage({ kind }) {
  const navigate = useNavigate();
  const isStudent = kind === "student";
  const title = isStudent ? "Student Management" : "Staff Management";
  const endpoint = isStudent ? "/students" : "/staff";
  const [records, setRecords] = useState([]);
  const [formOpen, setFormOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [savedRecord, setSavedRecord] = useState(null);
  const [photoFile, setPhotoFile] = useState(null);
  const [photoError, setPhotoError] = useState("");
  const [photoSettings, setPhotoSettings] = useState(DEFAULT_PHOTO_SETTINGS);
  const auth = useContext(AuthContext);
  const canManageFaceConsent = auth.user?.roles?.some((role) => ["Super Administrator", "Registrar"].includes(role));

  async function loadRecords() {
    setLoading(true);
    try {
      const { data } = await api.get(endpoint);
      setRecords(data.records || []);
      setError("");
    } catch (requestError) {
      setError(requestError.response?.data?.error || `Could not load ${kind} records.`);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { loadRecords(); }, [endpoint]);

  async function updateFaceConsent(record) {
    const optIn = !record.faceSearchOptIn;
    if (optIn && !window.confirm("Only continue after this person has explicitly consented to experimental face matching. Do you confirm their opt-in?")) return;
    setError("");
    try {
      const { data } = await api.patch(`/face-search/people/${record.personId}/consent`, { optIn });
      setRecords((current) => current.map((item) => item.personId === record.personId
        ? { ...item, faceSearchOptIn: data.faceSearchOptIn }
        : item));
    } catch (requestError) {
      setError(requestError.response?.data?.error || "Could not update face-matching consent.");
    }
  }

  async function register(event) {
    event.preventDefault();
    if (photoError) {
      setError(photoError);
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    const form = new FormData(event.currentTarget);
    const selectedPhoto = form.get("photo");
    const values = Object.fromEntries(
      [...form.entries()].filter(([key, value]) => key !== "photo" && value !== ""),
    );
    values.faceSearchOptIn = form.get("faceSearchOptIn") === "on";
    let recordSaved = Boolean(savedRecord);
    let photoWarning = "";
    try {
      const photo = selectedPhoto instanceof File && selectedPhoto.size > 0
        ? await createEditedPhoto(selectedPhoto, photoSettings)
        : null;
      let saved = savedRecord;
      if (!saved) {
        const { data: created } = await api.post(endpoint, values);
        saved = { record: created, values, photoUploaded: false };
        recordSaved = true;
        setSavedRecord(saved);
      }
      if (!saved.photoUploaded && photo) {
        const image = new FormData();
        image.append("photo", photo, photo.name);
        try {
          await api.post(`/people/${saved.record.personId}/photo`, image);
          saved = { ...saved, photoUploaded: true };
          setSavedRecord(saved);
        } catch (photoError) {
          photoWarning = photoError.response?.data?.error || "check the image type and 2 MB limit";
          setNotice(`Record saved, but photograph upload failed: ${photoError.response?.data?.error || "check the image type and 2 MB limit"}. The card application will still be created.`);
        }
      }
      const cardInput = {
        personId: saved.record.personId,
        expirationDate: saved.values.expirationDate,
        ...(isStudent ? { studentId: saved.record.id } : { staffId: saved.record.id }),
      };
      const { data: card } = await api.post("/cards", cardInput);
      setNotice(`Record saved. Card ${card.cardNumber} is waiting for approval.${photoWarning ? ` Photograph upload warning: ${photoWarning}.` : ""}`);
      setSavedRecord(null);
      setPhotoFile(null);
      setPhotoSettings(DEFAULT_PHOTO_SETTINGS);
      setFormOpen(false);
      await loadRecords();
      navigate("/cards", { state: { createdCardId: card.id } });
    } catch (requestError) {
      const requestMessage = requestError.response?.data?.error || requestError.message || "Check all required fields and retry.";
      if (recordSaved) await loadRecords();
      setError(recordSaved
        ? `The record was saved, but card application creation failed: ${requestMessage} Select Save again to retry without creating a duplicate record.`
        : `Could not save this record: ${requestMessage}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell>
      <div className="page-heading">
        <div><p className="eyebrow">Registry</p><h1>{title}</h1></div>
        <button className="primary-button" onClick={() => {
          setError("");
          if (formOpen) {
            setPhotoFile(null);
            setPhotoError("");
            setPhotoSettings(DEFAULT_PHOTO_SETTINGS);
          }
          setFormOpen((value) => !value);
        }}>
          {formOpen ? "Close form" : `Register ${isStudent ? "student" : "staff"}`}
        </button>
      </div>
      {error && <div className="alert-banner" role="alert">{error}</div>}
      {notice && <div className="success-banner" role="status">{notice}</div>}
      {formOpen && (
        <form className="panel registration-form" onSubmit={register}>
          <div className="panel-heading"><div><p className="eyebrow">New record</p><h2>Personal information</h2></div></div>
          <div className="form-grid">
            <label>{isStudent ? "Student ID" : "Staff ID"}<input name={isStudent ? "studentId" : "staffId"} required maxLength="50" /></label>
            <label>First name<input name="firstName" required maxLength="100" /></label>
            <label>Middle name<input name="middleName" maxLength="100" /></label>
            <label>Last name<input name="lastName" required maxLength="100" /></label>
            <label>Gender<select name="gender" defaultValue=""><option value="">Select…</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></select></label>
            <label>Date of birth<input name="dateOfBirth" type="date" required={isStudent} max={new Date().toISOString().slice(0, 10)} /></label>
            <label>Email<input name="email" type="email" /></label>
            <label>Phone<input name="phone" type="tel" maxLength="30" /></label>
            <label>College / office<input name="college" required={isStudent} /></label>
            <label>Department<input name="department" required={isStudent} /></label>
            {isStudent ? (
              <>
                <label>Degree program<input name="degreeProgram" required /></label>
                <label>Academic year<input name="academicYear" /></label>
                <label>Admission year<input name="admissionYear" type="number" min="1900" max="2200" /></label>
                <p className="form-section-note">Required student records — private details are stored securely and are not printed on the ID card.</p>
                <label>Mother's full name<input name="motherName" required maxLength="200" autoComplete="off" /></label>
                <label>Emergency contact name<input name="emergencyContactName" required maxLength="200" autoComplete="off" /></label>
                <label>Emergency contact phone<input name="emergencyContactPhone" type="tel" required maxLength="30" autoComplete="off" /></label>
                <label>Woreda<input name="woreda" required maxLength="120" autoComplete="address-level3" /></label>
                <label>Kebele<input name="kebele" required maxLength="120" autoComplete="off" /></label>
                <label>Zone<input name="zone" required maxLength="120" autoComplete="address-level2" /></label>
                <label>Region<input name="region" required maxLength="120" autoComplete="address-level1" /></label>
                <label>Nationality<input name="nationality" required maxLength="120" autoComplete="country-name" /></label>
              </>
            ) : (
              <>
                <label>Job title<input name="jobTitle" required /></label>
                <label>Office name<input name="officeName" /></label>
                <label>Employment date<input name="employmentDate" type="date" /></label>
              </>
            )}
            <label>Card expires<input name="expirationDate" type="date" min={new Date().toISOString().slice(0, 10)} required defaultValue={`${new Date().getFullYear() + 1}-06-30`} /></label>
            <label className="photo-input">Portrait photograph
              <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
                const file = event.target.files?.[0] || null;
                setPhotoError("");
                setPhotoFile(null);
                setPhotoSettings(DEFAULT_PHOTO_SETTINGS);
                if (!file) return;
                if (!PHOTO_TYPES.includes(file.type)) {
                  setPhotoError("Choose a JPG, PNG, or WebP portrait.");
                  event.target.value = "";
                  return;
                }
                if (file.size > MAX_PHOTO_SIZE) {
                  setPhotoError("The original photo must be 2 MB or smaller.");
                  event.target.value = "";
                  return;
                }
                setPhotoFile(file);
              }} />
              <small>JPG, PNG or WebP; maximum 2 MB. Crop and adjust before upload.</small>
            </label>
            <label className="face-consent-field">
              <span><input name="faceSearchOptIn" type="checkbox" /> Person explicitly opts in to experimental face matching</span>
              <small>Optional. Tick only after the person agrees; declining does not affect registration or services.</small>
            </label>
          </div>
          {photoError && <p className="photo-editor-error photo-selection-error" role="alert">{photoError}</p>}
          <PhotoEditor file={photoFile} settings={photoSettings} onSettingsChange={setPhotoSettings} />
          <div className="form-footer">
            <p>This creates a pending card application. Approval is required before QR issuance.</p>
            <button className="primary-button" type="submit" disabled={busy}>{busy ? "Saving…" : "Save record & apply for card"}</button>
          </div>
        </form>
      )}
      <article className="panel table-panel">
        <div className="table-toolbar">
          <div className="search-box table-search"><Search size={18} /><input placeholder={`Search ${isStudent ? "student" : "staff"} records`} onChange={(event) => {
            const query = event.target.value.toLowerCase();
            document.querySelectorAll("[data-record-row]").forEach((row) => {
              row.hidden = !row.textContent.toLowerCase().includes(query);
            });
          }} /></div>
          <button className="secondary-button" onClick={loadRecords}>Refresh</button>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>ID Number</th><th>College / Office</th><th>Department / Title</th><th>Status</th><th>Face search consent</th></tr></thead>
            <tbody>
              {loading ? <tr><td colSpan="6" className="empty-state">Loading records…</td></tr>
                : records.length === 0 ? <tr><td colSpan="6" className="empty-state">No records saved yet. Register the first record above.</td></tr>
                  : records.map((record) => (
                    <tr data-record-row key={record.id}>
                      <td>{record.name}</td><td>{record.identificationNumber}</td><td>{record.college || record.officeName || "—"}</td>
                      <td>{record.department || record.jobTitle || "—"}</td><td><span className={`status-chip ${String(record.status).toLowerCase()}`}>{record.status}</span></td>
                      <td className="face-consent-cell">
                        <span className={`status-chip ${record.faceSearchOptIn ? "issued" : "revoked"}`}>{record.faceSearchOptIn ? "Opted in" : "Opted out"}</span>
                        {canManageFaceConsent && <button className="secondary-button face-consent-toggle" type="button" onClick={() => updateFaceConsent(record)}>{record.faceSearchOptIn ? "Revoke" : "Record opt-in"}</button>}
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      </article>
    </Shell>
  );
}

function CardManagement({ pendingOnly = false }) {
  const location = useLocation();
  const [cards, setCards] = useState([]);
  const [selectedId, setSelectedId] = useState(location.state?.createdCardId || "");
  const [tokens, setTokens] = useState({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function loadCards() {
    try {
      const { data } = await api.get("/cards");
      setCards(data.records || []);
      if (selectedId && !data.records.some((card) => card.id === selectedId)) setSelectedId("");
    } catch (requestError) {
      setError(requestError.response?.data?.error || "Could not load cards. Sign in and check the database.");
    }
  }
  useEffect(() => { loadCards(); }, []);
  const visibleCards = pendingOnly ? cards.filter((card) => card.status === "pending") : cards;
  const selected = cards.find((card) => card.id === selectedId) || visibleCards[0] || null;
  const token = selected ? tokens[selected.id] || window.sessionStorage.getItem(`mau-card-token:${selected.id}`) || "" : "";
  const auth = useContext(AuthContext);
  const canApprove = auth.user?.roles?.some((role) => ["Super Administrator", "ID Card Officer"].includes(role));
  const canIssue = canApprove;

  async function updateCard(action) {
    if (!selected) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (action === "issue") {
        const { data } = await api.post(`/cards/${selected.id}/issue`);
        window.sessionStorage.setItem(`mau-card-token:${selected.id}`, data.token);
        setTokens((current) => ({ ...current, [selected.id]: data.token }));
        setNotice("Card issued. Its private QR token is ready; download or print the card now.");
      } else {
        await api.post(`/cards/${selected.id}/approve`);
        setNotice("Card approved. It can now be issued.");
      }
      await loadCards();
    } catch (requestError) {
      setError(requestError.response?.data?.error || `Card ${action} failed.`);
    } finally {
      setBusy(false);
    }
  }

  async function downloadPdf() {
    if (!selected || !token) {
      setError("Issue this card first. The private QR token is only available to this session after issuance.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await api.post(`/cards/${selected.id}/pdf`, { token }, { responseType: "blob" });
      const url = URL.createObjectURL(result.data);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${selected.cardNumber}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
      setNotice("CR80 PDF downloaded with front and back card faces.");
    } catch (requestError) {
      const message = requestError.response?.data instanceof Blob
        ? JSON.parse(await requestError.response.data.text()).error
        : "PDF generation failed.";
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  async function revokeCard() {
    if (!selected) return;
    const reason = window.prompt("Enter the reason for revoking this card:");
    if (!reason?.trim()) return;
    setBusy(true);
    setError("");
    try {
      await api.post(`/cards/${selected.id}/revoke`, { reason: reason.trim() });
      setNotice("Card revoked. Its QR verification token is now invalid.");
      window.sessionStorage.removeItem(`mau-card-token:${selected.id}`);
      setTokens((current) => {
        const next = { ...current };
        delete next[selected.id];
        return next;
      });
      await loadCards();
    } catch (requestError) {
      setError(requestError.response?.data?.error || "Card revocation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function printCard() {
    if (!selected || !token) {
      setError("Issue this card first. The active QR token is required before printing.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.post(`/cards/${selected.id}/print`, { token });
      window.print();
    } catch (requestError) {
      setError(requestError.response?.data?.error || "Could not prepare this card for printing.");
    } finally {
      setBusy(false);
    }
  }

  const selectable = visibleCards;
  return (
    <Shell>
      <div className="page-heading">
        <div><p className="eyebrow">Card Services</p><h1>{pendingOnly ? "Card Approval" : "ID Card Management"}</h1></div>
        <button className="secondary-button" onClick={loadCards}>Refresh cards</button>
      </div>
      {error && <div className="alert-banner" role="alert">{error}</div>}
      {notice && <div className="success-banner" role="status">{notice}</div>}
      <section className="card-workspace">
        <article className="panel card-list-panel">
          <div className="panel-heading"><div><p className="eyebrow">{selectable.length} record(s)</p><h2>{pendingOnly ? "Awaiting review" : "Saved cards"}</h2></div></div>
          <div className="card-list">
            {selectable.length === 0
              ? <div className="empty-note">No cards here yet. Register a student, staff member, or custom ID holder to apply for an ID.</div>
              : selectable.map((card) => (
                <button key={card.id} className={`card-list-item ${selected?.id === card.id ? "selected" : ""}`} onClick={() => setSelectedId(card.id)}>
                  <span className="list-avatar"><CreditCard size={18} /></span>
                  <span className="list-copy"><strong>{card.name}</strong><small>{card.cardNumber} · {card.cardType}</small></span>
                  <span className={`status-pill ${card.status}`}>{card.status}</span>
                </button>
              ))}
          </div>
        </article>
        <article className="panel card-studio">
          {selected ? (
            <>
              <div className="panel-heading"><div><p className="eyebrow">Interactive card preview</p><h2>{selected.name}</h2></div><span className={`status-pill ${selected.status}`}>{selected.status}</span></div>
              <div className="studio-preview">
                <CardPreview card={selected} token={token} />
              </div>
              <div className="card-actions">
                {selected.status === "pending" && canApprove && <button className="primary-button" disabled={busy} onClick={() => updateCard("approve")}>Approve application</button>}
                {selected.status === "approved" && canIssue && <button className="primary-button" disabled={busy} onClick={() => updateCard("issue")}>Issue card & generate QR</button>}
                {selected.status === "issued" && canIssue && <button className="primary-button" disabled={busy} onClick={() => updateCard("issue")}>Replace QR token</button>}
                {selected.status === "issued" && (
                  <>
                    <button className="secondary-button" disabled={busy || !token} onClick={printCard}><Printer size={17} /> Print preview</button>
                    <button className="secondary-button" disabled={busy || !token} onClick={downloadPdf}><Download size={17} /> Download CR80 PDF</button>
                    {canIssue && <button className="danger-button" disabled={busy} onClick={revokeCard}>Revoke card</button>}
                  </>
                )}
              </div>
              {selected.status === "issued" && !token && <p className="demo-note card-token-note">This session does not have the issued QR token. Use “Replace QR token” to rotate it before reprinting; the previous QR becomes invalid.</p>}
            </>
          ) : (
            <div className="placeholder-panel"><CircleHelp size={34} /><h2>Select or create a card application</h2><p>Registration records and card applications appear here from PostgreSQL.</p></div>
          )}
        </article>
      </section>
    </Shell>
  );
}

function QRVerificationLookup() {
  const [token, setToken] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  async function verify(event) {
    event.preventDefault();
    setError("");
    setResult(null);
    try {
      const { data } = await api.get(`/verify/${encodeURIComponent(token.trim())}`);
      setResult(data);
    } catch (requestError) {
      setError(requestError.response?.data?.error || "Unable to verify this QR token.");
    }
  }
  return (
    <Shell>
      <div className="page-heading"><div><p className="eyebrow">Card security</p><h1>QR Verification</h1></div></div>
      <article className="panel verify-panel">
        <h2>Enter the scanned QR token</h2>
        <p>Scanning the QR code printed on a card opens the public verification page automatically.</p>
        <form className="verify-form" onSubmit={verify}>
          <label>Verification token<input value={token} onChange={(event) => setToken(event.target.value)} required minLength="32" /></label>
          <button className="primary-button">Verify card</button>
        </form>
        {error && <div className="alert-banner">{error}</div>}
        {result && <div className={`verification-result ${result.valid ? "valid" : "invalid"}`}>
          <strong>{result.valid ? "Valid university ID" : "Card not valid"}</strong>
          <span>{result.status} · {result.name} · {result.identificationNumber} · {result.department} · Expires {result.expires || "Not specified"}</span>
        </div>}
      </article>
    </Shell>
  );
}

function PublicVerification() {
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const token = window.location.pathname.split("/").pop();
  useEffect(() => {
    api.get(`/verify/${encodeURIComponent(token)}`)
      .then(({ data }) => setResult(data))
      .catch((requestError) => setError(requestError.response?.data?.error || "QR token is invalid or could not be verified."));
  }, [token]);
  return (
    <main className="verification-page">
      <div className="verification-card">
        <Brand />
        <p className="verification-intro">Official university ID verification</p>
        {error && <div className="verification-result invalid"><strong>Verification failed</strong><span>{error}</span></div>}
        {result && <>
          <div className={`verification-result ${result.valid ? "valid" : "invalid"}`}>
            <BadgeCheck size={34} />
            <strong>{result.valid ? "Valid university ID" : "Card not valid"}</strong>
            <span>{result.valid ? "This card is active and authorized." : `Card status: ${result.status}.`}</span>
          </div>
          <dl>
            <div><dt>Verification status</dt><dd>{result.status}</dd></div>
            <div><dt>Cardholder</dt><dd>{result.name}</dd></div>
            <div><dt>ID number</dt><dd>{result.identificationNumber}</dd></div>
            <div><dt>Department / office</dt><dd>{result.department}</dd></div>
            <div><dt>Card type</dt><dd>{result.cardType}</dd></div>
            <div><dt>Expires</dt><dd>{result.expires ? String(result.expires).slice(0, 10) : "Not specified"}</dd></div>
          </dl>
          <p className="verification-note">Compare these details with the printed card and cardholder. A valid QR confirms the university record, but cannot prove a physical card has not been copied.</p>
        </>}
      </div>
    </main>
  );
}

function readLogoFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("The selected logo could not be read."));
    };
    reader.onerror = () => reject(new Error("The selected logo could not be read."));
    reader.readAsDataURL(file);
  });
}

function AccountSettings() {
  const auth = useContext(AuthContext);
  const [profile, setProfile] = useState({ firstName: "", lastName: "", email: "" });
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    api.get("/auth/me")
      .then(({ data }) => {
        if (active) {
          setProfile({
            firstName: data.first_name,
            lastName: data.last_name,
            email: data.email,
          });
        }
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.error || "Could not load administrator account details.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  async function saveAccount(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (newPassword && newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }

    setBusy(true);
    try {
      const { data } = await api.put("/settings/account", {
        ...profile,
        currentPassword,
        ...(newPassword ? { newPassword } : {}),
      });
      window.localStorage.setItem("mau-session-token", data.token);
      auth.setUser(data.user);
      setProfile({
        firstName: data.user.firstName,
        lastName: data.user.lastName,
        email: data.user.email,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setNotice("Administrator account updated. Other signed-in sessions have been revoked.");
    } catch (requestError) {
      setError(requestError.response?.data?.error || "Could not update administrator account.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="panel account-settings">
      <div className="panel-heading">
        <div><p className="eyebrow">Security</p><h2>My administrator account</h2></div>
      </div>
      <p className="settings-description">Update the signed-in administrator’s name, email, or password. Your current password is required to save changes.</p>
      {error && <div className="alert-banner" role="alert">{error}</div>}
      {notice && <div className="success-banner" role="status">{notice}</div>}
      <form className="form-grid account-settings-form" onSubmit={saveAccount}>
        <label>First name
          <input value={profile.firstName} onChange={(event) => setProfile((current) => ({ ...current, firstName: event.target.value }))} required maxLength="100" disabled={loading || busy} />
        </label>
        <label>Last name
          <input value={profile.lastName} onChange={(event) => setProfile((current) => ({ ...current, lastName: event.target.value }))} required maxLength="100" disabled={loading || busy} />
        </label>
        <label>Email
          <input type="email" value={profile.email} onChange={(event) => setProfile((current) => ({ ...current, email: event.target.value }))} required maxLength="255" autoComplete="email" disabled={loading || busy} />
        </label>
        <label>Current password
          <input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required autoComplete="current-password" disabled={loading || busy} />
        </label>
        <label>New password <small>Leave blank to keep your current password.</small>
          <input type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} minLength="12" maxLength="128" autoComplete="new-password" disabled={loading || busy} />
        </label>
        <label>Confirm new password
          <input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength="12" maxLength="128" autoComplete="new-password" disabled={loading || busy || !newPassword} />
        </label>
        <div className="account-password-note">Saving changes signs out other active sessions. You will remain signed in here.</div>
        <div className="form-footer account-form-footer">
          <p>Use at least 12 characters; maximum 72 UTF-8 bytes.</p>
          <button className="primary-button" type="submit" disabled={loading || busy}>{busy ? "Saving…" : "Save account changes"}</button>
        </div>
      </form>
    </article>
  );
}

function BrandingSettings() {
  const auth = useContext(AuthContext);
  const { branding, setBranding } = useContext(BrandingContext);
  const logoInputRef = useRef(null);
  const [universityName, setUniversityName] = useState(branding.universityName);
  const [shortName, setShortName] = useState(branding.shortName);
  const [logoOverride, setLogoOverride] = useState(undefined);
  const [websiteColor, setWebsiteColor] = useState(branding.websiteColor || DEFAULT_BRANDING.websiteColor);
  const [cardHeaderStartColor, setCardHeaderStartColor] = useState(branding.cardHeaderStartColor || DEFAULT_BRANDING.cardHeaderStartColor);
  const [cardHeaderEndColor, setCardHeaderEndColor] = useState(branding.cardHeaderEndColor || DEFAULT_BRANDING.cardHeaderEndColor);
  const [cardTextColor, setCardTextColor] = useState(branding.cardTextColor || DEFAULT_BRANDING.cardTextColor);
  const [cardBackgroundColor, setCardBackgroundColor] = useState(branding.cardBackgroundColor || DEFAULT_BRANDING.cardBackgroundColor);
  const [cardDesign, setCardDesign] = useState(branding.cardDesign || DEFAULT_BRANDING.cardDesign);
  const [previewStudentType, setPreviewStudentType] = useState("Student");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const canEdit = auth.user?.roles?.includes("Super Administrator");

  useEffect(() => {
    setUniversityName(branding.universityName);
    setShortName(branding.shortName);
    setLogoOverride(undefined);
    setWebsiteColor(branding.websiteColor || DEFAULT_BRANDING.websiteColor);
    setCardHeaderStartColor(branding.cardHeaderStartColor || DEFAULT_BRANDING.cardHeaderStartColor);
    setCardHeaderEndColor(branding.cardHeaderEndColor || DEFAULT_BRANDING.cardHeaderEndColor);
    setCardTextColor(branding.cardTextColor || DEFAULT_BRANDING.cardTextColor);
    setCardBackgroundColor(branding.cardBackgroundColor || DEFAULT_BRANDING.cardBackgroundColor);
    setCardDesign(branding.cardDesign || DEFAULT_BRANDING.cardDesign);
  }, [branding]);

  async function saveBranding(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { data } = await api.put("/settings/branding", {
        universityName,
        shortName,
        websiteColor,
        cardHeaderStartColor,
        cardHeaderEndColor,
        cardTextColor,
        cardBackgroundColor,
        cardDesign,
        ...(logoOverride === undefined ? {} : { logoDataUrl: logoOverride }),
      });
      setBranding(data);
      setNotice("Branding, colors, and card design saved. The website, card previews, and new PDFs now use these settings.");
    } catch (requestError) {
      setError(requestError.response?.data?.error || "Could not save university branding.");
    } finally {
      setBusy(false);
    }
  }

  async function chooseLogo(event) {
    const file = event.target.files?.[0];
    setError("");
    if (!file) return;
    if (!BRAND_LOGO_TYPES.includes(file.type)) {
      setError("Choose a PNG, JPG, or WebP logo.");
      event.target.value = "";
      return;
    }
    if (file.size > MAX_BRAND_LOGO_SIZE) {
      setError("The logo must be 1 MB or smaller.");
      event.target.value = "";
      return;
    }
    try {
      setLogoOverride(await readLogoFile(file));
    } catch (fileError) {
      setError(fileError.message);
      event.target.value = "";
    }
  }

  function useDefaultLogo() {
    setLogoOverride(null);
    if (logoInputRef.current) logoInputRef.current.value = "";
  }

  function resetDesign() {
    setWebsiteColor(DEFAULT_BRANDING.websiteColor);
    setCardHeaderStartColor(DEFAULT_BRANDING.cardHeaderStartColor);
    setCardHeaderEndColor(DEFAULT_BRANDING.cardHeaderEndColor);
    setCardTextColor(DEFAULT_BRANDING.cardTextColor);
    setCardBackgroundColor(DEFAULT_BRANDING.cardBackgroundColor);
    setCardDesign(DEFAULT_BRANDING.cardDesign);
  }

  if (!canEdit) {
    return (
      <Shell>
        <div className="alert-banner" role="alert">Only a Super Administrator can change university branding.</div>
      </Shell>
    );
  }

  const previewLogo = logoOverride === undefined
    ? branding.logoDataUrl || "/mau-logo.png"
    : logoOverride || "/mau-logo.png";
  const previewBranding = {
    ...branding,
    universityName,
    shortName,
    logoDataUrl: logoOverride === undefined ? branding.logoDataUrl : logoOverride,
    websiteColor,
    cardHeaderStartColor,
    cardHeaderEndColor,
    cardTextColor,
    cardBackgroundColor,
    cardDesign,
  };

  return (
    <Shell>
      <div className="page-heading">
        <div><p className="eyebrow">Administration</p><h1>System Settings</h1></div>
      </div>
      {error && <div className="alert-banner" role="alert">{error}</div>}
      {notice && <div className="success-banner" role="status">{notice}</div>}
      <form className="panel branding-settings" onSubmit={saveBranding}>
        <div className="panel-heading">
          <div><p className="eyebrow">Identity and display</p><h2>University branding</h2></div>
        </div>
        <p className="settings-description">Customize the university name and logo, website accent, and ID-card colors and design. Preview card changes before saving.</p>
        <div className="branding-settings-grid">
          <div className="branding-logo-preview">
            <img src={previewLogo} alt="University logo preview" />
            <label>University logo
              <input ref={logoInputRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={chooseLogo} />
              <small>PNG, JPG, or WebP; maximum 1 MB.</small>
            </label>
            <button type="button" className="secondary-button" onClick={useDefaultLogo}>Use default logo</button>
          </div>
          <div className="form-grid branding-fields">
            <label>University name
              <input value={universityName} onChange={(event) => setUniversityName(event.target.value)} required minLength="2" maxLength="160" />
            </label>
            <label>Short name / abbreviation
              <input value={shortName} onChange={(event) => setShortName(event.target.value)} required maxLength="30" />
            </label>
            <label>Website accent color
              <input type="color" value={websiteColor} onChange={(event) => setWebsiteColor(event.target.value)} />
            </label>
            <label>Card header start color
              <input type="color" value={cardHeaderStartColor} onChange={(event) => setCardHeaderStartColor(event.target.value)} />
            </label>
            <label>Card header end color
              <input type="color" value={cardHeaderEndColor} onChange={(event) => setCardHeaderEndColor(event.target.value)} />
            </label>
            <label>Card details color
              <input type="color" value={cardTextColor} onChange={(event) => setCardTextColor(event.target.value)} />
            </label>
            <label>Card background color
              <input type="color" value={cardBackgroundColor} onChange={(event) => setCardBackgroundColor(event.target.value)} />
            </label>
            <label>Card design
              <select value={cardDesign} onChange={(event) => setCardDesign(event.target.value)}>
                <option value="classic">Classic</option>
                <option value="modern">Modern</option>
                <option value="minimal">Minimal</option>
              </select>
            </label>
            <p className="settings-description">Saved settings are shared by all staff and applied to new card printouts and PDF downloads.</p>
            <div className="branding-preview-area">
              <p className="eyebrow">Live ID card preview</p>
              <CardFace
                compact
                brandingOverride={previewBranding}
                card={{ name: "Sample Cardholder", identificationNumber: "MAU-DEMO", cardType: previewStudentType, department: "Department", college: "College", expirationDate: "2027-06-30" }}
              />
            </div>
          </div>
        </div>
        <div className="form-footer">
          <p>Existing printed cards do not change; download or print them again after updating the branding.</p>
          <div className="branding-form-actions">
            <button type="button" className="secondary-button" onClick={resetDesign}>Reset colors and design</button>
            <button className="primary-button" type="submit" disabled={busy}>{busy ? "Saving…" : "Save branding"}</button>
          </div>
        </div>
      </form>
      <IdCategorySettings onBuiltInTypeDraftChange={(type, name, isDraft) => {
        if (type === "student" || isDraft) setPreviewStudentType(name);
      }} />
      <AccountSettings />
    </Shell>
  );
}

function PlaceholderPage({ title }) {
  return (
    <Shell>
      <div className="page-heading"><div><p className="eyebrow">University configuration</p><h1>{title}</h1></div></div>
      <article className="panel placeholder-panel"><CircleHelp size={34} /><h2>Configuration module</h2><p>This section will be added after the registration and ID issue workflow is validated.</p></article>
    </Shell>
  );
}

function PrivateRoutes() {
  const auth = useContext(AuthContext);
  const canUseFaceSearch = auth.user?.roles?.some((role) => ["Super Administrator", "Registrar", "ID Card Officer"].includes(role));
  const canRegisterCustom = auth.user?.roles?.some((role) => ["Super Administrator", "Registrar"].includes(role));
  return (
    <Routes>
      <Route path="/" element={<Shell><Dashboard /></Shell>} />
      <Route path="/students" element={<RecordsPage kind="student" />} />
      <Route path="/staff" element={<RecordsPage kind="staff" />} />
      <Route path="/other-records" element={<Shell><CustomRecordsPage canRegister={canRegisterCustom} /></Shell>} />
      <Route path="/cards" element={<CardManagement />} />
      <Route path="/approvals" element={<CardManagement pendingOnly />} />
      <Route path="/verify-card" element={<QRVerificationLookup />} />
      <Route path="/face-search" element={canUseFaceSearch ? <Shell><FaceSearch /></Shell> : <Navigate to="/" replace />} />
      <Route path="/reports" element={<PlaceholderPage title="Reports" />} />
      <Route path="/settings" element={<BrandingSettings />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function AppRoutes() {
  const auth = useContext(AuthContext);
  return (
    <Routes>
      <Route path="/verify/:token" element={<PublicVerification />} />
      <Route path="*" element={auth.user ? <PrivateRoutes /> : <SignIn />} />
    </Routes>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [branding, setBranding] = useState(DEFAULT_BRANDING);
  const [checking, setChecking] = useState(Boolean(window.localStorage.getItem("mau-session-token")));
  useEffect(() => {
    let active = true;
    api.get("/settings/branding")
      .then(({ data }) => {
        if (active) setBranding({ ...DEFAULT_BRANDING, ...data });
      })
      .catch((error) => console.error("Could not load university branding:", error));
    return () => { active = false; };
  }, []);
  useEffect(() => {
    document.title = `${branding.shortName || branding.universityName} ID Management`;
    const root = document.documentElement;
    root.style.setProperty("--blue", branding.websiteColor || DEFAULT_BRANDING.websiteColor);
    root.style.setProperty("--card-header-start", branding.cardHeaderStartColor || DEFAULT_BRANDING.cardHeaderStartColor);
    root.style.setProperty("--card-header-end", branding.cardHeaderEndColor || DEFAULT_BRANDING.cardHeaderEndColor);
    root.style.setProperty("--card-text", branding.cardTextColor || DEFAULT_BRANDING.cardTextColor);
    root.style.setProperty("--card-background", branding.cardBackgroundColor || DEFAULT_BRANDING.cardBackgroundColor);
    const icon = document.querySelector('link[rel="icon"]');
    if (icon) icon.href = branding.logoDataUrl || "/mau-logo.png";
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.content = branding.websiteColor || DEFAULT_BRANDING.websiteColor;
  }, [branding]);
  useEffect(() => {
    const token = window.localStorage.getItem("mau-session-token");
    if (!token) return;
    api.get("/auth/me")
      .then(({ data }) => setUser({ ...data, name: `${data.first_name} ${data.last_name}` }))
      .catch(() => window.localStorage.removeItem("mau-session-token"))
      .finally(() => setChecking(false));
  }, []);
  if (checking) return <main className="auth-page"><p>Checking your session…</p></main>;
  return (
    <BrandingContext.Provider value={{ branding, setBranding }}>
      <AuthContext.Provider value={{ user, setUser }}>
        <BrowserRouter><AppRoutes /></BrowserRouter>
      </AuthContext.Provider>
    </BrandingContext.Provider>
  );
}
