import { Camera, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import api from "./services/api";

const SCAN_MAX_BYTES = 5 * 1024 * 1024;
const MATCH_OPTIONS = { order: 2, multiplier: 1000, min: 0, max: 1 };
let humanPromise;

async function loadHuman() {
  if (!humanPromise) {
    humanPromise = (async () => {
      const { Human } = await import("@vladmandic/human");
      const human = new Human({
        backend: "webgl",
        debug: false,
        modelBasePath: "/face-models/",
        face: {
          enabled: true,
          detector: { modelPath: "blazeface.json", minConfidence: 0.6, maxDetected: 2 },
          mesh: { enabled: true, modelPath: "facemesh.json" },
          description: { enabled: false },
          mobilefacenet: { enabled: true, modelPath: "mobilefacenet.json" },
          iris: { enabled: false },
          emotion: { enabled: false },
          attention: { enabled: false },
          antispoof: { enabled: false },
          liveness: { enabled: false },
          gear: { enabled: false },
        },
        body: { enabled: false },
        hand: { enabled: false },
        object: { enabled: false },
        gesture: { enabled: false },
        segmentation: { enabled: false },
      });
      await human.load();
      return human;
    })().catch((error) => {
      humanPromise = undefined;
      throw error;
    });
  }
  return humanPromise;
}

function openImage(blob) {
  const url = URL.createObjectURL(blob);
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ image, url });
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("The selected image could not be opened."));
    };
    image.src = url;
  });
}

function faceWithVisibleEyes(result) {
  if (result.face.length !== 1) return null;
  const [face] = result.face;
  if (!face.annotations?.leftEye?.length || !face.annotations?.rightEye?.length) return null;
  if (!face.embedding?.length) return null;
  return face;
}

export default function FaceSearch() {
  const [candidates, setCandidates] = useState([]);
  const [candidateLoading, setCandidateLoading] = useState(true);
  const [candidateError, setCandidateError] = useState("");
  const [scanFile, setScanFile] = useState(null);
  const [scanPreview, setScanPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [results, setResults] = useState([]);
  const [skippedPhotos, setSkippedPhotos] = useState(0);
  const fileInput = useRef(null);

  useEffect(() => {
    let active = true;
    api.get("/face-search/candidates")
      .then(({ data }) => {
        if (active) setCandidates(data.records || []);
      })
      .catch((requestError) => {
        if (active) setCandidateError(requestError.response?.data?.error || "Could not load opted-in candidate records.");
      })
      .finally(() => {
        if (active) setCandidateLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!scanFile) {
      setScanPreview("");
      return undefined;
    }
    const url = URL.createObjectURL(scanFile);
    setScanPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [scanFile]);

  async function logScan(candidateCount, faceCount, suggestionCount, status) {
    await api.post("/face-search/audit", {
      candidateCount,
      faceCount,
      suggestionCount,
      status,
    });
  }

  async function scan() {
    if (!scanFile || busy || candidateLoading || candidateError) return;
    setBusy(true);
    setError("");
    setNotice("");
    setResults([]);
    setSkippedPhotos(0);
    setProgress("Loading local face and eye detection models…");

    let candidateCount = candidates.length;
    let faceCount = 0;
    let scanImage;
    try {
      const human = await loadHuman();
      scanImage = await openImage(scanFile);
      const inputResult = await human.detect(scanImage.image);
      faceCount = inputResult.face.length;

      if (faceCount === 0) {
        await logScan(candidateCount, faceCount, 0, "no_face");
        setNotice("No face was detected. Use a well-lit, front-facing photo and try again.");
        return;
      }
      if (faceCount !== 1) {
        await logScan(candidateCount, faceCount, 0, "multiple_faces");
        setNotice("Use an image with only one person in frame.");
        return;
      }

      const inputFace = faceWithVisibleEyes(inputResult);
      if (!inputFace) {
        await logScan(candidateCount, faceCount, 0, "no_eyes");
        setNotice("A single face with both eyes clearly visible is required.");
        return;
      }
      if (candidateCount === 0) {
        await logScan(candidateCount, faceCount, 0, "no_match");
        setNotice("There are no active, opted-in records with photos to compare. Use manual record search.");
        return;
      }

      const matches = [];
      let failedPhotos = 0;
      for (let index = 0; index < candidates.length; index += 1) {
        const candidate = candidates[index];
        setProgress(`Checking opted-in photos locally (${index + 1} of ${candidateCount})…`);
        let candidateImage;
        try {
          const { data } = await api.get(`/people/${candidate.personId}/photo`, { responseType: "blob" });
          candidateImage = await openImage(data);
          const candidateResult = await human.detect(candidateImage.image);
          const candidateFace = faceWithVisibleEyes(candidateResult);
          if (candidateFace) {
            const similarity = human.match.similarity(inputFace.embedding, candidateFace.embedding, MATCH_OPTIONS);
            matches.push({ ...candidate, similarity });
          } else {
            failedPhotos += 1;
          }
        } catch (requestError) {
          if (requestError.response?.status === 401 || requestError.response?.status === 403) throw requestError;
          failedPhotos += 1;
        } finally {
          if (candidateImage?.url) URL.revokeObjectURL(candidateImage.url);
        }
      }

      const suggestions = matches
        .filter((match) => match.similarity >= 0.5)
        .sort((left, right) => right.similarity - left.similarity)
        .slice(0, 5);
      const status = suggestions.length > 0 ? "suggestions" : "no_match";
      await logScan(candidateCount, faceCount, suggestions.length, status);
      setResults(suggestions);
      setSkippedPhotos(failedPhotos);
      setNotice(suggestions.length > 0
        ? "Possible candidates found. Similarity scores are not probabilities; manually verify each person against an official ID."
        : "No reliable suggestion reached the prototype threshold. Use manual record search.");
    } catch (requestError) {
      setError(requestError.response?.data?.error || requestError.message || "The scan could not be completed.");
    } finally {
      if (scanImage?.url) URL.revokeObjectURL(scanImage.url);
      setProgress("");
      setBusy(false);
    }
  }

  function chooseScan(event) {
    setError("");
    setNotice("");
    setResults([]);
    const file = event.target.files?.[0] || null;
    if (file && !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Choose a JPG, PNG, or WebP camera image.");
      event.target.value = "";
      setScanFile(null);
      return;
    }
    if (file && file.size > SCAN_MAX_BYTES) {
      setError("The scan image must be 5 MB or smaller.");
      event.target.value = "";
      setScanFile(null);
      return;
    }
    setScanFile(file);
  }

  return (
    <section className="face-search-page">
      <div className="page-heading">
        <div><p className="eyebrow">Experimental · opt-in only</p><h1>Face & eye scan</h1></div>
      </div>
      <div className="alert-banner face-search-warning" role="note">
        <ShieldCheck size={20} />
        <p>Suggestions only—not identity proof or an access decision. Scores are not probabilities and have not been validated on university photos. Always verify against an official ID; manual lookup remains available.</p>
      </div>
      {candidateError && <div className="alert-banner" role="alert">{candidateError}</div>}
      {error && <div className="alert-banner" role="alert">{error}</div>}
      {notice && <div className="success-banner" role="status">{notice}</div>}
      <div className="face-search-layout">
        <article className="panel face-search-capture">
          <div className="panel-heading"><div><p className="eyebrow">Device photo</p><h2>Capture or select a face</h2></div><Camera size={22} /></div>
          <p>Use a clear, front-facing photo with one person and both eyes visible. On supported phones, the camera opens automatically.</p>
          <label className="face-scan-file">
            Camera photo
            <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" capture="user" onChange={chooseScan} disabled={busy} />
            <small>JPG, PNG, or WebP · maximum 5 MB</small>
          </label>
          {scanPreview && <img className="face-scan-preview" src={scanPreview} alt="Selected face scan preview" />}
          <button className="primary-button face-scan-button" type="button" onClick={scan} disabled={!scanFile || busy || candidateLoading || Boolean(candidateError) || candidates.length === 0}>
            {busy ? "Scanning…" : "Scan opted-in records"}
          </button>
          {candidateLoading && <p className="face-search-progress">Loading consented records…</p>}
          {!candidateLoading && !candidateError && <p className="face-search-progress">{candidates.length} active opted-in record(s) with photos available.</p>}
          {progress && <p className="face-search-progress" role="status">{progress}</p>}
          {skippedPhotos > 0 && <p className="face-search-progress" role="status">{skippedPhotos} candidate photo(s) could not be analyzed and were skipped.</p>}
        </article>
        <article className="panel face-search-results">
          <div className="panel-heading"><div><p className="eyebrow">Human review required</p><h2>Possible matches</h2></div></div>
          {results.length === 0
            ? <p className="empty-note">Scan a photo to see suggestions. No camera image or face descriptor is saved or sent to the server.</p>
            : <div className="face-match-list">
              {results.map((candidate) => (
                <div className="face-match-item" key={candidate.personId}>
                  <div><strong>{candidate.name}</strong><span>{candidate.recordType} · {candidate.identificationNumber}</span><small>{candidate.college || "—"} · {candidate.department || "—"}</small></div>
                  <span className="face-match-score" title="Experimental similarity index, not a probability">{candidate.similarity.toFixed(2)} similarity</span>
                </div>
              ))}
            </div>}
        </article>
      </div>
      <p className="face-search-footnote">Only explicitly opted-in active records are compared. Photos and face descriptors are processed in this browser session; descriptors are not saved. This prototype does not perform liveness detection.</p>
    </section>
  );
}
