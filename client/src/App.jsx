import { useEffect, useRef, useState } from "react";
import * as tus from "tus-js-client";
import "./App.css";

export default function App() {
  const uploadRef = useRef(null);

  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("Idle");
  const [paused, setPaused] = useState(false);
  const [fileInfo, setFileInfo] = useState(null);
  const [hasPendingUpload, setHasPendingUpload] = useState(false);
  const [allDoneMessage, setAllDoneMessage] = useState("");
  const [uploadUrl, setUploadUrl] = useState(null);

  const currentUploadPromiseRef = useRef(null);

  const STORAGE_KEY = "tus-active-upload";

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    console.log(saved);
    if (saved) {
      const data = JSON.parse(saved);
      setProgress(data.progress || 0);
      setFileInfo(data.fileInfo);
      setUploadUrl(data.uploadUrl || null);
      setHasPendingUpload(true);
      setStatus("⚠ Unfinished upload detected");
    }
  }, []);

  const startUpload = async (file) => {
    if (!file) return;

    return new Promise(async (resolve) => {
      const info = {
        name: file.name,
        size: (file.size / (1024 * 1024)).toFixed(2) + " MB",
      };

      setFileInfo(info);
      setStatus("Preparing upload...");
      setPaused(false);

      const upload = new tus.Upload(file, {
        endpoint: "http://localhost:5000/files",
        retryDelays: [0, 1000, 3000, 5000],
        metadata: {
          filename: file.name,
          filetype: file.type,
        },

        onError(err) {
          console.error(err);
          setStatus("Network issue – auto-resuming");
        },

        onProgress(bytesUploaded, bytesTotal) {
          const percent = Math.floor((bytesUploaded / bytesTotal) * 100);
          setProgress(percent);

          // Store upload URL when available
          if (upload.url) {
            setUploadUrl(upload.url);
          }

          localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({
              progress: percent,
              fileInfo: info,
              uploadUrl: upload.url,
            })
          );

          setStatus(" Uploading...");
        },

        onSuccess() {
          setProgress(100);
          localStorage.removeItem(STORAGE_KEY);
          setHasPendingUpload(false);
          setStatus("Upload completed");
          setUploadUrl(null);
          if (currentUploadPromiseRef.current?.resolve) {
            currentUploadPromiseRef.current.resolve();
          }
        },
      });

      const previousUploads = await upload.findPreviousUploads();
      if (previousUploads.length) {
        upload.resumeFromPreviousUpload(previousUploads[0]);
        setStatus("Resuming previous upload");
        setUploadUrl(previousUploads[0].url);
      }

      uploadRef.current = upload;
      currentUploadPromiseRef.current = { resolve };
      upload.start();

      // Check for URL after a short delay (URL is set after initial POST)
      setTimeout(() => {
        if (upload.url) {
          setUploadUrl(upload.url);
        }
      }, 100);
    });
  };

  const handleFileChange = async (e) => {
    setAllDoneMessage("");
    const files = Array.from(e.target.files || []);
    const pdfFiles = files.filter((file) => file.type === "application/pdf");

    for (const file of pdfFiles) {
      await startUpload(file);
    }
    e.target.value = null;

    if (pdfFiles.length > 0) {
      setProgress(0);
      setFileInfo(null);
      setUploadUrl(null);
      setPaused(false);
      setHasPendingUpload(false);
      setStatus("Idle");
      setAllDoneMessage("All files uploaded successfully.");
      uploadRef.current = null;
    }
  };

  const pauseUpload = () => {
    uploadRef.current?.abort();
    setPaused(true);
    setStatus("Paused");
  };

  const resumeUpload = () => {
    uploadRef.current?.start();
    setPaused(false);
    setStatus("Uploading...");
  };

  const cancelUpload = async () => {
    // Delete the partial upload from server if URL exists
    const urlToDelete = uploadUrl || uploadRef.current?.url;
    if (urlToDelete) {
      try {
        await fetch(urlToDelete, {
          method: "DELETE",
          headers: {
            "Tus-Resumable": "1.0.0",
          },
        });
      } catch (error) {
        console.error("Error deleting partial upload:", error);
      }
    }

    uploadRef.current?.abort();
    uploadRef.current = null;
    if (currentUploadPromiseRef.current?.resolve) {
      currentUploadPromiseRef.current.resolve();
    }
    localStorage.removeItem(STORAGE_KEY);
    setProgress(0);
    setFileInfo(null);
    setUploadUrl(null);
    setPaused(false);
    setHasPendingUpload(false);
    setStatus("Upload cancelled");
    setAllDoneMessage("");
  };

  return (
    <div className="page">
      <div className="card">
        <h2>Resumable Upload</h2>

        {hasPendingUpload && (
          <p className="warning">
            Unfinished upload found — select the same file to resume
          </p>
        )}

        {allDoneMessage && <p className="success">{allDoneMessage}</p>}

        <input
          type="file"
          multiple
          accept="application/pdf"
          onChange={handleFileChange}
        />

        {fileInfo && (
          <div className="fileInfo">
            <span>{fileInfo.name}</span>
            <span>{fileInfo.size}</span>
          </div>
        )}

        <div className="progressTrack">
          <div className="progressFill" style={{ width: `${progress}%` }}>
            {progress > 5 && <span>{progress}%</span>}
          </div>
        </div>

        <p>{status}</p>

        {uploadRef.current && (
          <div className="buttons">
            {!paused ? (
              <button onClick={pauseUpload}> Pause</button>
            ) : (
              <button onClick={resumeUpload}> Resume</button>
            )}
            <button onClick={cancelUpload} className="cancel">
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
