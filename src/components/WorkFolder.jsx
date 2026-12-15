import { useEffect, useId, useRef, useState } from 'react'
import { subscribeProfile } from '../session.js'
import { useTurnstile, withTurnstile } from '../turnstile.js'
import './WorkFolder.css'

const CANVA_RE = /https:\/\/(?:www\.)?canva\.com\/design\/([A-Za-z0-9_-]{8,64})\/([A-Za-z0-9_-]{8,128})\/(?:watch|view)(?=[?"'\s<#]|$)/g

function decodeHtmlEntities(raw) {
  if (!raw || !raw.includes('&')) return raw
  const doc = new DOMParser().parseFromString(raw, 'text/html')
  return doc.documentElement.textContent || raw
}

function parseCanvaClient(raw) {
  const value = decodeHtmlEntities((raw || '').trim()).trim()
  if (!value) return { empty: true, valid: false, embedUrl: '' }
  const pairs = new Map()
  for (const match of value.matchAll(CANVA_RE)) {
    pairs.set(`${match[1]}:${match[2]}`, { id: match[1], token: match[2] })
  }
  if (pairs.size !== 1) return { empty: false, valid: false, embedUrl: '' }
  const { id, token } = pairs.values().next().value
  return {
    empty: false,
    valid: true,
    embedUrl: `https://www.canva.com/design/${id}/${token}/watch?embed`,
  }
}

async function readJson(response) {
  const text = await response.text()
  const data = text ? JSON.parse(text) : null
  if (!response.ok) {
    const error = new Error(data?.detail || 'Cererea nu a putut fi trimisă.')
    error.status = response.status
    throw error
  }
  return data
}

function megabytes(bytes) {
  return (bytes / (1024 * 1024)).toLocaleString('ro-RO', { maximumFractionDigits: 1 })
}

function fileSize(bytes) {
  if (bytes < 100 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${megabytes(bytes)} MB`
}

function formatWhen(iso) {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('ro-RO', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function isPdfFile(file) {
  if (!file) return false
  if (file.type === 'application/pdf') return true
  return file.name.toLowerCase().endsWith('.pdf')
}

function UploadIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 16V4m0 0-4.5 4.5M12 4l4.5 4.5M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2" />
    </svg>
  )
}

function FileIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7l-4-4Z" />
      <path d="M14 3v4h4" />
    </svg>
  )
}

function CheckIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 13l4.5 4.5L19 7.5" />
    </svg>
  )
}

function CloseIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  )
}

function CanvaFrame({ url, title }) {
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    setLoaded(false)
  }, [url])

  return (
    <div className={loaded ? 'work-embed is-loaded' : 'work-embed'}>
      {!loaded ? <div className="work-embed-skeleton skeleton" aria-hidden="true" /> : null}
      <iframe
        src={url}
        title={title}
        loading="lazy"
        sandbox="allow-scripts allow-same-origin allow-popups allow-presentation"
        allow="fullscreen"
        onLoad={() => setLoaded(true)}
      />
    </div>
  )
}

function PdfFrame({ src, title, loading = false, error = '', onRetry }) {
  const ready = Boolean(src) && !loading && !error

  return (
    <div className={ready ? 'work-embed work-embed--pdf is-loaded' : 'work-embed work-embed--pdf'}>
      {error ? (
        <div className="work-embed-state" role="alert">
          <span>{error}</span>
          {onRetry ? (
            <button type="button" className="work-btn work-btn--strong" onClick={onRetry}>
              reîncearcă
            </button>
          ) : null}
        </div>
      ) : null}
      {!error && !ready ? (
        <div className="work-embed-skeleton skeleton" aria-hidden="true" />
      ) : null}
      {ready ? (
        <iframe
          src={`${src}#navpanes=0&view=FitH`}
          title={title}
        />
      ) : null}
    </div>
  )
}

export default function WorkFolder({ onRepair }) {
  const [folder, setFolder] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busyAction, setBusyAction] = useState('')
  const [mode, setMode] = useState('pdf')
  const [file, setFile] = useState(null)
  const [filePreviewUrl, setFilePreviewUrl] = useState('')
  const [previewPicked, setPreviewPicked] = useState(false)
  const [fileError, setFileError] = useState('')
  const [dragging, setDragging] = useState(false)
  const [canva, setCanva] = useState('')
  const [canvaTouched, setCanvaTouched] = useState(false)
  const [openPreviews, setOpenPreviews] = useState({})
  const [previewKind, setPreviewKind] = useState({})
  const [pdfCache, setPdfCache] = useState({})
  const [confirmDeleteId, setConfirmDeleteId] = useState('')
  const fileInputRef = useRef(null)
  const dropDepthRef = useRef(0)
  const noticeTimerRef = useRef(0)
  const scrolledRef = useRef(false)
  const pdfUrlsRef = useRef(new Map())
  const submissionCheck = useTurnstile('submission')
  const pdfInputId = useId()
  const canvaInputId = useId()
  const canvaErrorId = useId()
  const pdfErrorId = useId()

  const flashNotice = (text) => {
    window.clearTimeout(noticeTimerRef.current)
    setNotice(text)
    noticeTimerRef.current = window.setTimeout(() => setNotice(''), 4000)
  }

  useEffect(() => () => {
    window.clearTimeout(noticeTimerRef.current)
    for (const url of pdfUrlsRef.current.values()) URL.revokeObjectURL(url)
    pdfUrlsRef.current.clear()
  }, [])

  useEffect(() => {
    if (!file) {
      setFilePreviewUrl('')
      setPreviewPicked(false)
      return undefined
    }
    const url = URL.createObjectURL(file)
    setFilePreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const loadPdfPreview = (versionId) => {
    setPdfCache((prev) => {
      const current = prev[versionId]
      if (current?.url || current?.loading) return prev
      return { ...prev, [versionId]: { url: '', loading: true, error: '' } }
    })
    fetch(`/api/me/submissions/${versionId}/file`, { credentials: 'include' })
      .then(async (response) => {
        if (!response.ok) {
          const data = await response.json().catch(() => null)
          throw new Error(data?.detail || 'Fișierul PDF nu poate fi încărcat.')
        }
        return response.blob()
      })
      .then((blob) => {
        const pdfBlob = blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' })
        const previous = pdfUrlsRef.current.get(versionId)
        if (previous) URL.revokeObjectURL(previous)
        const url = URL.createObjectURL(pdfBlob)
        pdfUrlsRef.current.set(versionId, url)
        setPdfCache((prev) => ({ ...prev, [versionId]: { url, loading: false, error: '' } }))
      })
      .catch((err) => {
        setPdfCache((prev) => ({
          ...prev,
          [versionId]: { url: '', loading: false, error: err.message || 'Fișierul PDF nu poate fi încărcat.' },
        }))
      })
  }

  const syncFolder = (data) => {
    setFolder(data)
    const versionsList = data?.versions || []
    const alive = new Set(versionsList.map((version) => version.id))
    for (const [id, url] of pdfUrlsRef.current.entries()) {
      if (!alive.has(id)) {
        URL.revokeObjectURL(url)
        pdfUrlsRef.current.delete(id)
      }
    }
    setOpenPreviews((prev) => {
      const next = { ...prev }
      for (const version of versionsList) {
        if (!(version.id in next)) {
          next[version.id] = Boolean(version.chosen)
        }
      }
      return next
    })
    setPreviewKind((prev) => {
      const next = { ...prev }
      for (const version of versionsList) {
        if (!(version.id in next)) {
          next[version.id] = version.embed_url ? 'canva' : 'pdf'
        }
      }
      return next
    })
  }

  const load = () => {
    fetch('/api/me/submissions', { credentials: 'include' })
      .then(readJson)
      .then(syncFolder)
      .catch((err) => setError(err.message))
  }

  useEffect(() => {
    load()
    return subscribeProfile(load)
  }, [])

  useEffect(() => {
    if (!folder || scrolledRef.current || window.location.hash !== '#lucrare') return
    scrolledRef.current = true
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    document.getElementById('lucrare')?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' })
  }, [folder])

  useEffect(() => {
    for (const version of folder?.versions || []) {
      const isOpen = Boolean(openPreviews[version.id])
      const activeKind = version.embed_url ? (previewKind[version.id] || 'canva') : 'pdf'
      if (!isOpen || activeKind !== 'pdf') continue
      const entry = pdfCache[version.id]
      if (!entry) loadPdfPreview(version.id)
    }
  }, [folder, openPreviews, previewKind, pdfCache])

  const quotaBytes = folder?.quota_bytes || 0
  const usedBytes = folder?.used_bytes || 0
  const remainingBytes = Math.max(0, quotaBytes - usedBytes)
  const parsedCanva = mode === 'canva' ? parseCanvaClient(canva) : { empty: true, valid: false, embedUrl: '' }
  const canvaInvalid = mode === 'canva' && !parsedCanva.empty && !parsedCanva.valid
  const showCanvaError = canvaInvalid && canvaTouched
  const busy = Boolean(busyAction)

  const selectFile = (candidate) => {
    setError('')
    if (!candidate) {
      setFile(null)
      setFileError('')
      return
    }
    if (!isPdfFile(candidate)) {
      setFile(null)
      setFileError('Fișierul trebuie să fie PDF.')
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }
    if (quotaBytes > 0 && candidate.size > remainingBytes) {
      setFile(null)
      setFileError(`Fișierul (${fileSize(candidate.size)}) depășește spațiul disponibil (${fileSize(remainingBytes)}).`)
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }
    setFile(candidate)
    setFileError('')
  }

  const clearFile = () => {
    setFile(null)
    setFileError('')
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const onDragEnter = (event) => {
    event.preventDefault()
    event.stopPropagation()
    dropDepthRef.current += 1
    if (event.dataTransfer?.types?.includes('Files')) setDragging(true)
  }

  const onDragOver = (event) => {
    event.preventDefault()
    event.stopPropagation()
  }

  const onDragLeave = (event) => {
    event.preventDefault()
    event.stopPropagation()
    dropDepthRef.current = Math.max(0, dropDepthRef.current - 1)
    if (dropDepthRef.current === 0) setDragging(false)
  }

  const onDrop = (event) => {
    event.preventDefault()
    event.stopPropagation()
    dropDepthRef.current = 0
    setDragging(false)
    if (busy) return
    const dropped = event.dataTransfer?.files?.[0]
    if (dropped) selectFile(dropped)
  }

  const upload = (event) => {
    event.preventDefault()
    if (!file) {
      setFileError('Alege un fișier PDF.')
      fileInputRef.current?.focus()
      return
    }
    if (mode === 'canva' && (parsedCanva.empty || !parsedCanva.valid)) {
      setCanvaTouched(true)
      document.getElementById(canvaInputId)?.focus()
      return
    }
    const body = new FormData()
    body.append('pdf', file)
    body.append('canva', mode === 'canva' ? canva.trim() : '')
    setBusyAction('upload')
    setError('')
    setNotice('')
    withTurnstile(submissionCheck, (turnstile_token) => {
      body.append('turnstile_token', turnstile_token)
      return fetch('/api/me/submissions', { method: 'POST', credentials: 'include', body })
    })
      .then(readJson)
      .then((data) => {
        syncFolder(data)
        setFile(null)
        setFileError('')
        setCanva('')
        setCanvaTouched(false)
        if (fileInputRef.current) fileInputRef.current.value = ''
        flashNotice('Versiunea a fost încărcată.')
      })
      .catch((err) => setError(err.message))
      .finally(() => setBusyAction(''))
  }

  const choose = (id) => {
    setBusyAction(`choose:${id}`)
    setError('')
    setConfirmDeleteId('')
    fetch(`/api/me/submissions/${id}/choose`, { method: 'POST', credentials: 'include' })
      .then(readJson)
      .then((data) => {
        syncFolder(data)
        flashNotice('Versiunea aleasă a fost actualizată.')
      })
      .catch((err) => setError(err.message))
      .finally(() => setBusyAction(''))
  }

  const remove = (id) => {
    setBusyAction(`delete:${id}`)
    setError('')
    setConfirmDeleteId('')
    fetch(`/api/me/submissions/${id}`, { method: 'DELETE', credentials: 'include' })
      .then(readJson)
      .then((data) => {
        syncFolder(data)
        flashNotice('Versiunea a fost ștearsă.')
      })
      .catch((err) => setError(err.message))
      .finally(() => setBusyAction(''))
  }

  const download = (version) => {
    const cachedUrl = pdfUrlsRef.current.get(version.id)
    if (cachedUrl) {
      const link = document.createElement('a')
      link.href = cachedUrl
      link.download = version.pdf_name || 'lucrare.pdf'
      link.click()
      return
    }
    setBusyAction(`download:${version.id}`)
    setError('')
    fetch(`/api/me/submissions/${version.id}/file`, { credentials: 'include' })
      .then(async (response) => {
        if (!response.ok) {
          const data = await response.json().catch(() => null)
          throw new Error(data?.detail || 'Fișierul nu poate fi descărcat.')
        }
        return response.blob()
      })
      .then((blob) => {
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = version.pdf_name || 'lucrare.pdf'
        link.click()
        URL.revokeObjectURL(url)
      })
      .catch((err) => setError(err.message))
      .finally(() => setBusyAction(''))
  }

  const togglePreview = (id) => {
    setOpenPreviews((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const selectPreviewKind = (id, kind) => {
    setPreviewKind((prev) => ({ ...prev, [id]: kind }))
  }

  if (!folder && !error) return null

  const usedPct = quotaBytes > 0 ? Math.min(100, (usedBytes / quotaBytes) * 100) : 0
  const pendingPct = quotaBytes > 0 && file ? Math.min(100 - usedPct, (file.size / quotaBytes) * 100) : 0
  const canUpload = Boolean(folder?.open && folder?.ready)
  const versions = folder?.versions || []
  const submitDisabled = busy || !file || Boolean(fileError) || (mode === 'canva' && !parsedCanva.valid)

  const onModeKey = (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const next = mode === 'pdf' ? 'canva' : 'pdf'
    setMode(next)
    document.getElementById(`work-mode-${next}`)?.focus()
  }

  return (
    <section className="team-works work-folder" id="lucrare" aria-label="lucrare">
      <header className="work-head">
        <h2>lucrare</h2>
        {folder ? (
          <div className="work-quota">
            <span className="work-quota-text">
              {megabytes(usedBytes)} / {megabytes(quotaBytes)} MB
            </span>
            <div
              className="work-quota-track"
              role="progressbar"
              aria-label="Spațiu folosit"
              aria-valuemin={0}
              aria-valuemax={Math.round(quotaBytes / (1024 * 1024))}
              aria-valuenow={Number((usedBytes / (1024 * 1024)).toFixed(1))}
            >
              <span className="work-quota-used" style={{ width: `${usedPct}%` }} />
              {pendingPct > 0 ? (
                <span className="work-quota-pending" style={{ left: `${usedPct}%`, width: `${pendingPct}%` }} />
              ) : null}
            </div>
          </div>
        ) : null}
      </header>

      {error ? <p className="work-feedback work-feedback--error" role="alert">{error}</p> : null}
      {notice ? <p className="work-feedback work-feedback--notice" role="status" aria-live="polite">{notice}</p> : null}

      {folder && !folder.open ? (
        <p className="work-status">Predarea este închisă.</p>
      ) : null}

      {folder && folder.open && !folder.ready ? (
        <div className="work-status work-status--action">
          <span>Datele echipei sunt incomplete.</span>
          {onRepair ? (
            <button type="button" className="work-btn work-btn--strong" onClick={onRepair}>
              completează acum
            </button>
          ) : null}
        </div>
      ) : null}

      {canUpload ? (
        <form className="work-form" onSubmit={upload} noValidate>
          <div className="work-modes" role="tablist" aria-label="format lucrare">
            <button
              id="work-mode-pdf"
              type="button"
              role="tab"
              aria-selected={mode === 'pdf'}
              tabIndex={mode === 'pdf' ? 0 : -1}
              className={mode === 'pdf' ? 'work-mode is-active' : 'work-mode'}
              onClick={() => setMode('pdf')}
              onKeyDown={onModeKey}
              disabled={busy}
            >
              PDF
            </button>
            <button
              id="work-mode-canva"
              type="button"
              role="tab"
              aria-selected={mode === 'canva'}
              tabIndex={mode === 'canva' ? 0 : -1}
              className={mode === 'canva' ? 'work-mode is-active' : 'work-mode'}
              onClick={() => setMode('canva')}
              onKeyDown={onModeKey}
              disabled={busy}
            >
              PDF + Canva
            </button>
          </div>

          <div className="work-field-block">
            <div
              className={[
                'work-drop',
                dragging ? 'is-dragging' : '',
                file ? 'has-file' : '',
                fileError ? 'has-error' : '',
              ].filter(Boolean).join(' ')}
              onDragEnter={onDragEnter}
              onDragOver={onDragOver}
              onDragLeave={onDragLeave}
              onDrop={onDrop}
            >
              <input
                ref={fileInputRef}
                id={pdfInputId}
                name="pdf"
                type="file"
                className="work-file-input"
                accept="application/pdf,.pdf"
                disabled={busy}
                aria-invalid={fileError ? true : undefined}
                aria-describedby={fileError ? pdfErrorId : undefined}
                onChange={(event) => selectFile(event.target.files?.[0] || null)}
              />
              {file ? (
                <div className="work-file-picked">
                  <span className="work-file-icon"><FileIcon /></span>
                  <div className="work-file-meta">
                    <span className="work-file-name" title={file.name}>{file.name}</span>
                    <span className="work-file-size">{fileSize(file.size)}</span>
                  </div>
                  <div className="work-file-actions">
                    <button
                      type="button"
                      className="work-btn"
                      aria-expanded={previewPicked}
                      onClick={() => setPreviewPicked((prev) => !prev)}
                      disabled={busy}
                    >
                      {previewPicked ? 'ascunde' : 'previzualizare'}
                    </button>
                    <label htmlFor={pdfInputId} className="work-btn">schimbă</label>
                    <button
                      type="button"
                      className="work-icon-btn"
                      onClick={clearFile}
                      disabled={busy}
                      aria-label="Elimină fișierul PDF"
                    >
                      <CloseIcon />
                    </button>
                  </div>
                </div>
              ) : (
                <label htmlFor={pdfInputId} className="work-drop-label">
                  <span className="work-drop-icon"><UploadIcon /></span>
                  <span className="work-drop-main">
                    {dragging ? 'Eliberează PDF-ul aici' : 'Alege sau trage PDF-ul'}
                  </span>
                  <span className="work-drop-meta">
                    {remainingBytes > 0 ? `disponibil ${fileSize(remainingBytes)}` : 'spațiu plin'}
                  </span>
                </label>
              )}
            </div>
            {file && previewPicked && filePreviewUrl ? (
              <PdfFrame src={filePreviewUrl} title={file.name} />
            ) : null}
            {fileError ? (
              <p id={pdfErrorId} className="work-field-error" role="alert">{fileError}</p>
            ) : null}
          </div>

          {mode === 'canva' ? (
            <div className="work-field-block work-canva-block">
              <label htmlFor={canvaInputId} className="work-label">
                <span>link sau embed Canva</span>
                {parsedCanva.valid ? (
                  <span className="work-canva-ok">
                    <CheckIcon />
                    <span>detectat</span>
                  </span>
                ) : null}
              </label>
              <div className="work-input-row">
                <input
                  id={canvaInputId}
                  type="text"
                  className={showCanvaError ? 'work-input has-error' : 'work-input'}
                  value={canva}
                  onChange={(event) => setCanva(event.target.value)}
                  onBlur={() => setCanvaTouched(true)}
                  placeholder="https://www.canva.com/design/..."
                  autoComplete="off"
                  spellCheck={false}
                  disabled={busy}
                  aria-invalid={showCanvaError ? true : undefined}
                  aria-describedby={showCanvaError ? canvaErrorId : undefined}
                />
                {canva ? (
                  <button
                    type="button"
                    className="work-icon-btn"
                    onClick={() => {
                      setCanva('')
                      setCanvaTouched(false)
                    }}
                    disabled={busy}
                    aria-label="Șterge linkul Canva"
                  >
                    <CloseIcon />
                  </button>
                ) : null}
              </div>
              {showCanvaError ? (
                <p id={canvaErrorId} className="work-field-error" role="alert">
                  Linkul trebuie să fie un design Canva.
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="work-submit-row">
            <div className="turnstile-group">
              <div ref={submissionCheck.containerRef} className="turnstile" />
            </div>
            <button type="submit" className="work-btn work-btn--strong" disabled={submitDisabled}>
              {busyAction === 'upload' ? 'se încarcă…' : 'încarcă'}
            </button>
          </div>
        </form>
      ) : null}

      {versions.length ? (
        <div className="work-versions">
          <div className="work-versions-head">
            <h3>versiuni</h3>
            <span className="work-versions-count">{versions.length}</span>
          </div>
          <ul className="work-list">
            {versions.map((version) => {
              const previewOpen = Boolean(openPreviews[version.id])
              const activeKind = version.embed_url ? (previewKind[version.id] || 'canva') : 'pdf'
              const pdfEntry = pdfCache[version.id]
              const confirmingDelete = confirmDeleteId === version.id
              const isDownloading = busyAction === `download:${version.id}`
              const isChoosing = busyAction === `choose:${version.id}`
              const isDeleting = busyAction === `delete:${version.id}`
              return (
                <li
                  key={version.id}
                  className={version.chosen ? 'work-item is-chosen' : 'work-item'}
                >
                  <div className="work-item-row">
                    <div className="work-item-info">
                      <span className="work-item-name" title={version.pdf_name || 'lucrare.pdf'}>
                        {version.pdf_name || 'lucrare.pdf'}
                      </span>
                      <div className="work-item-meta">
                        {version.chosen ? (
                          <span className="work-chosen-mark">
                            <CheckIcon />
                            <span>aleasă</span>
                          </span>
                        ) : null}
                        <span>{version.kind === 'canva' ? 'Canva' : 'PDF'}</span>
                        <span className="work-num">{fileSize(version.pdf_size)}</span>
                        <span className="work-num">{formatWhen(version.created_at)}</span>
                      </div>
                    </div>

                    <div className="work-item-actions">
                      <button
                        type="button"
                        className="work-btn"
                        aria-expanded={previewOpen}
                        onClick={() => togglePreview(version.id)}
                      >
                        {previewOpen ? 'ascunde' : 'previzualizare'}
                      </button>
                      <button
                        type="button"
                        className="work-btn"
                        onClick={() => download(version)}
                        disabled={isDownloading}
                      >
                        {isDownloading ? 'se descarcă…' : 'descarcă'}
                      </button>
                      {folder.open && !version.chosen ? (
                        <button
                          type="button"
                          className="work-btn work-btn--strong"
                          onClick={() => choose(version.id)}
                          disabled={busy}
                        >
                          {isChoosing ? 'se alege…' : 'alege'}
                        </button>
                      ) : null}
                      {folder.open ? (
                        confirmingDelete ? (
                          <span
                            className="work-confirm"
                            onKeyDown={(event) => {
                              if (event.key === 'Escape') setConfirmDeleteId('')
                            }}
                          >
                            <button
                              type="button"
                              className="work-btn work-btn--strong"
                              onClick={() => remove(version.id)}
                              disabled={busy}
                            >
                              {isDeleting ? 'se șterge…' : 'confirmă'}
                            </button>
                            <button
                              type="button"
                              className="work-btn"
                              onClick={() => setConfirmDeleteId('')}
                              disabled={busy}
                            >
                              anulează
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="work-btn work-btn--muted"
                            onClick={() => setConfirmDeleteId(version.id)}
                            disabled={busy}
                          >
                            șterge
                          </button>
                        )
                      ) : null}
                    </div>
                  </div>

                  {previewOpen ? (
                    <div className="work-preview">
                      {version.embed_url ? (
                        <div className="work-preview-tabs" role="tablist" aria-label="tip previzualizare">
                          <button
                            type="button"
                            role="tab"
                            aria-selected={activeKind === 'canva'}
                            className={activeKind === 'canva' ? 'work-preview-tab is-active' : 'work-preview-tab'}
                            onClick={() => selectPreviewKind(version.id, 'canva')}
                          >
                            Canva
                          </button>
                          <button
                            type="button"
                            role="tab"
                            aria-selected={activeKind === 'pdf'}
                            className={activeKind === 'pdf' ? 'work-preview-tab is-active' : 'work-preview-tab'}
                            onClick={() => selectPreviewKind(version.id, 'pdf')}
                          >
                            PDF
                          </button>
                        </div>
                      ) : null}
                      {activeKind === 'canva' && version.embed_url ? (
                        <CanvaFrame url={version.embed_url} title={version.pdf_name || 'Canva'} />
                      ) : (
                        <PdfFrame
                          src={pdfEntry?.url || ''}
                          title={version.pdf_name || 'lucrare.pdf'}
                          loading={!pdfEntry || pdfEntry.loading}
                          error={pdfEntry?.error || ''}
                          onRetry={() => {
                            setPdfCache((prev) => {
                              const next = { ...prev }
                              delete next[version.id]
                              return next
                            })
                          }}
                        />
                      )}
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}
    </section>
  )
}
