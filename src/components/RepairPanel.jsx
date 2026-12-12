import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTurnstile, withTurnstile } from '../turnstile.js'
import './RepairPanel.css'

const UNIT_TYPES = [
  { value: 'scoala', label: 'Școală' },
  { value: 'club', label: 'Club' },
  { value: 'palat', label: 'Palat' },
  { value: 'centru_excelenta', label: 'Centru de Excelență' },
]

const SECTION_IDS = ['webtoon', 'unitate', 'membri', 'coordonatori', 'acorduri']

let rowSeq = 0
function nextKey() {
  rowSeq += 1
  return `row-${rowSeq}`
}

function blankMember() {
  return { _key: nextKey(), full_name: '', unit_name: '', locality: '', school_class: '' }
}

function blankCoordinator() {
  return { _key: nextKey(), full_name: '', email: '', phone: '' }
}

function cleanMember(row) {
  return {
    full_name: (row.full_name || '').trim(),
    unit_name: (row.unit_name || '').trim(),
    locality: (row.locality || '').trim(),
    school_class: (row.school_class || '').trim(),
  }
}

function cleanCoordinator(row) {
  return {
    full_name: (row.full_name || '').trim(),
    email: (row.email || '').trim(),
    phone: (row.phone || '').trim(),
  }
}

function rowValues(row, keys) {
  return keys.map((key) => (row[key] || '').trim())
}

function hasAnyValue(row, keys) {
  return rowValues(row, keys).some((value) => value !== '')
}

function isCompleteRow(row, keys) {
  return rowValues(row, keys).every((value) => value !== '')
}

const MEMBER_KEYS = ['full_name', 'unit_name', 'locality', 'school_class']
const COORDINATOR_KEYS = ['full_name', 'email', 'phone']

function seed(registration) {
  const existingMembers = (registration.members || []).map((row) => ({
    _key: row.id || nextKey(),
    full_name: row.full_name || '',
    unit_name: row.unit_name || '',
    locality: row.locality || '',
    school_class: row.school_class || '',
  }))
  const members = existingMembers.length >= 2
    ? existingMembers
    : [...existingMembers, ...Array.from({ length: 2 - existingMembers.length }, blankMember)]

  const existingCoordinators = (registration.coordinators || []).map((row) => ({
    _key: row.id || nextKey(),
    full_name: row.full_name || '',
    email: row.email || '',
    phone: row.phone || '',
  }))
  const coordinators = existingCoordinators.length >= 1
    ? existingCoordinators
    : [blankCoordinator()]

  return {
    title: registration.title || '',
    category_id: registration.category_id || '',
    primary_unit_name: registration.primary_unit_name || '',
    primary_locality: registration.primary_locality || '',
    primary_county: registration.primary_county || '',
    unit_type: registration.unit_type || '',
    gdpr_consent: Boolean(registration.gdpr_consent),
    partnership_ack: Boolean(registration.partnership_ack),
    members,
    coordinators,
  }
}

function samePeople(a, b, keys) {
  if (a.length !== b.length) return false
  return a.every((row, index) => keys.every((key) => (row[key] || '').trim() === (b[index][key] || '').trim()))
}

function readable(err) {
  if (err && err.message === 'Failed to fetch') {
    return 'API-ul nu răspunde. Pornește backend-ul și reîncarcă pagina.'
  }
  return (err && err.message) || 'Cererea nu a putut fi trimisă.'
}

async function api(path, { method = 'GET', body } = {}) {
  const headers = {}
  if (body !== undefined) headers['content-type'] = 'application/json'
  const response = await fetch(path, {
    method,
    credentials: 'include',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }
  if (!response.ok) {
    const detail = data && data.detail
    const error = new Error(typeof detail === 'string' ? detail : 'Cererea nu a putut fi trimisă.')
    error.status = response.status
    throw error
  }
  return data
}

function computeProgress(draft, categories) {
  if (!draft) return null
  const activeIds = new Set(categories.filter((c) => c.active !== false).map((c) => c.id))
  const titleOk = draft.title.trim().length >= 3 && draft.title.trim().length <= 100
  const categoryOk = Boolean(draft.category_id) && (activeIds.size === 0 || activeIds.has(draft.category_id))

  const unitNameOk = draft.primary_unit_name.trim().length > 0
  const localityOk = draft.primary_locality.trim().length > 0
  const countyOk = draft.primary_county.trim().length > 0
  const unitTypeOk = Boolean(draft.unit_type)

  const filledMembers = draft.members.filter((row) => hasAnyValue(row, MEMBER_KEYS))
  const completeMembers = filledMembers.filter((row) => isCompleteRow(row, MEMBER_KEYS)).length
  const partialMembers = filledMembers.length - completeMembers
  const membersOk = completeMembers >= 2 && completeMembers <= 6 && partialMembers === 0

  const filledCoordinators = draft.coordinators.filter((row) => hasAnyValue(row, COORDINATOR_KEYS))
  const completeCoordinators = filledCoordinators.filter((row) => isCompleteRow(row, COORDINATOR_KEYS)).length
  const partialCoordinators = filledCoordinators.length - completeCoordinators
  const coordinatorsOk = completeCoordinators >= 1 && completeCoordinators <= 2 && partialCoordinators === 0

  const gdprOk = Boolean(draft.gdpr_consent)
  const partnershipOk = Boolean(draft.partnership_ack)

  const webtoonCount = (titleOk ? 1 : 0) + (categoryOk ? 1 : 0)
  const unitCount = (unitNameOk ? 1 : 0) + (localityOk ? 1 : 0) + (countyOk ? 1 : 0) + (unitTypeOk ? 1 : 0)
  const agreementsCount = (gdprOk ? 1 : 0) + (partnershipOk ? 1 : 0)

  const sections = [
    {
      id: 'webtoon',
      label: 'webtoon',
      count: `${webtoonCount}/2`,
      complete: titleOk && categoryOk,
    },
    {
      id: 'unitate',
      label: 'unitate',
      count: `${unitCount}/4`,
      complete: unitNameOk && localityOk && countyOk && unitTypeOk,
    },
    {
      id: 'membri',
      label: 'membri',
      count: completeMembers < 2 ? `${completeMembers}/2–6` : `${completeMembers}/6`,
      complete: membersOk,
    },
    {
      id: 'coordonatori',
      label: 'coordonatori',
      count: completeCoordinators < 1 ? `${completeCoordinators}/1–2` : `${completeCoordinators}/2`,
      complete: coordinatorsOk,
    },
    {
      id: 'acorduri',
      label: 'acorduri',
      count: `${agreementsCount}/2`,
      complete: gdprOk && partnershipOk,
    },
  ]

  const ready = sections.every((section) => section.complete)
  const firstIncomplete = sections.find((section) => !section.complete)?.id || 'webtoon'

  return {
    sections,
    ready,
    firstIncomplete,
    completeMembers,
    completeCoordinators,
    flags: {
      titleOk,
      categoryOk,
      unitNameOk,
      localityOk,
      countyOk,
      unitTypeOk,
      membersOk,
      coordinatorsOk,
      gdprOk,
      partnershipOk,
    },
  }
}

export default function RepairPanel({ onClose, onSaved }) {
  const [registration, setRegistration] = useState(null)
  const [categories, setCategories] = useState([])
  const [draft, setDraft] = useState(null)
  const [activeSection, setActiveSection] = useState('webtoon')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const bodyRef = useRef(null)
  const sectionRefs = useRef({})
  const didInitialScrollRef = useRef(false)
  const pendingFocusRef = useRef('')
  const scrollLockUntilRef = useRef(0)

  const registrationCheck = useTurnstile('registration')
  const peopleCheck = useTurnstile('people')
  const submitCheck = useTurnstile('registration-submit')

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [])

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, busy])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    Promise.all([
      api('/api/me/registration'),
      api('/api/edition').catch(() => null),
    ])
      .then(([regData, editionData]) => {
        if (cancelled) return
        setRegistration(regData)
        setDraft(seed(regData))
        const allCategories = editionData?.categories || []
        setCategories(allCategories.filter((category) => category.active !== false))
        setLoading(false)
      })
      .catch((err) => {
        if (!cancelled) {
          setError(readable(err))
          setLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  const progress = useMemo(() => computeProgress(draft, categories), [draft, categories])

  const scrollToSection = (id, { instant = false } = {}) => {
    const container = bodyRef.current
    const target = sectionRefs.current[id]
    setActiveSection(id)
    if (!container || !target) return
    const reduced = instant || window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const containerRect = container.getBoundingClientRect()
    const targetRect = target.getBoundingClientRect()
    const top = Math.max(0, container.scrollTop + (targetRect.top - containerRect.top) - 20)
    scrollLockUntilRef.current = Date.now() + (reduced ? 120 : 450)
    container.scrollTo({ top, behavior: reduced ? 'auto' : 'smooth' })
  }

  useEffect(() => {
    if (loading || !progress || didInitialScrollRef.current) return
    didInitialScrollRef.current = true
    const targetId = progress.firstIncomplete
    setActiveSection(targetId)
    if (targetId !== 'webtoon') {
      window.requestAnimationFrame(() => scrollToSection(targetId, { instant: true }))
    }
  }, [loading, progress])

  useEffect(() => {
    const container = bodyRef.current
    if (!container || loading) return undefined
    const onScroll = () => {
      if (Date.now() < scrollLockUntilRef.current) return
      const containerTop = container.getBoundingClientRect().top
      const atBottom = container.scrollTop + container.clientHeight >= container.scrollHeight - 8
      if (atBottom) {
        setActiveSection(SECTION_IDS[SECTION_IDS.length - 1])
        return
      }
      let current = SECTION_IDS[0]
      for (const id of SECTION_IDS) {
        const node = sectionRefs.current[id]
        if (!node) continue
        const offset = node.getBoundingClientRect().top - containerTop
        if (offset <= 80) current = id
      }
      setActiveSection(current)
    }
    container.addEventListener('scroll', onScroll, { passive: true })
    return () => container.removeEventListener('scroll', onScroll)
  }, [loading])

  useEffect(() => {
    const key = pendingFocusRef.current
    if (!key) return
    pendingFocusRef.current = ''
    const el = bodyRef.current?.querySelector(`[data-row-first="${key}"]`)
    if (el) {
      el.focus()
      el.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    }
  }, [draft?.members.length, draft?.coordinators.length])

  const patchField = (key, value) => {
    setError('')
    setNotice('')
    setDraft((current) => (current ? { ...current, [key]: value } : current))
  }

  const patchRow = (listKey, index, field, value) => {
    setError('')
    setNotice('')
    setDraft((current) => {
      if (!current) return current
      return {
        ...current,
        [listKey]: current[listKey].map((row, i) => (i === index ? { ...row, [field]: value } : row)),
      }
    })
  }

  const addMember = () => {
    setError('')
    setNotice('')
    const row = blankMember()
    pendingFocusRef.current = row._key
    setDraft((current) => {
      if (!current || current.members.length >= 6) return current
      return { ...current, members: [...current.members, row] }
    })
  }

  const removeMember = (index) => {
    setError('')
    setNotice('')
    setDraft((current) => {
      if (!current || current.members.length <= 1) return current
      return { ...current, members: current.members.filter((_, i) => i !== index) }
    })
  }

  const addCoordinator = () => {
    setError('')
    setNotice('')
    const row = blankCoordinator()
    pendingFocusRef.current = row._key
    setDraft((current) => {
      if (!current || current.coordinators.length >= 2) return current
      return { ...current, coordinators: [...current.coordinators, row] }
    })
  }

  const removeCoordinator = (index) => {
    setError('')
    setNotice('')
    setDraft((current) => {
      if (!current || current.coordinators.length <= 1) return current
      return { ...current, coordinators: current.coordinators.filter((_, i) => i !== index) }
    })
  }

  const canEdit = !registration || registration.edit_window === 'team'

  const save = async (event) => {
    event.preventDefault()
    if (!registration || !draft || busy || !canEdit) return
    setError('')
    setNotice('')

    const trimmedTitle = draft.title.trim()
    if (trimmedTitle && (trimmedTitle.length < 3 || trimmedTitle.length > 100)) {
      setError('Titlul trebuie să aibă între 3 și 100 de caractere.')
      scrollToSection('webtoon')
      return
    }

    const filledMembers = draft.members.filter((row) => hasAnyValue(row, MEMBER_KEYS))
    if (filledMembers.length > 6) {
      setError('Echipa poate avea cel mult 6 membri.')
      scrollToSection('membri')
      return
    }
    if (filledMembers.some((row) => !isCompleteRow(row, MEMBER_KEYS))) {
      setError('Pentru fiecare membru adăugat, completează numele, unitatea, localitatea și clasa.')
      scrollToSection('membri')
      return
    }

    const filledCoordinators = draft.coordinators.filter((row) => hasAnyValue(row, COORDINATOR_KEYS))
    if (filledCoordinators.length > 2) {
      setError('Echipa poate avea cel mult 2 profesori coordonatori.')
      scrollToSection('coordonatori')
      return
    }
    if (filledCoordinators.some((row) => !isCompleteRow(row, COORDINATOR_KEYS))) {
      setError('Pentru fiecare coordonator adăugat, completează numele, emailul și telefonul.')
      scrollToSection('coordonatori')
      return
    }

    const fields = {}
    for (const key of ['title', 'primary_unit_name', 'primary_locality', 'primary_county']) {
      const prev = (registration[key] || '').trim()
      const next = draft[key].trim()
      if (next !== prev) fields[key] = next || null
    }
    for (const key of ['category_id', 'unit_type']) {
      const prev = registration[key] || ''
      const next = draft[key] || ''
      if (next !== prev) fields[key] = next || null
    }
    if (Boolean(draft.gdpr_consent) !== Boolean(registration.gdpr_consent)) {
      fields.gdpr_consent = Boolean(draft.gdpr_consent)
    }
    if (Boolean(draft.partnership_ack) !== Boolean(registration.partnership_ack)) {
      fields.partnership_ack = Boolean(draft.partnership_ack)
    }

    const nextMembers = filledMembers.map(cleanMember)
    const nextCoordinators = filledCoordinators.map(cleanCoordinator)
    const prevMembers = (registration.members || []).map(cleanMember)
    const prevCoordinators = (registration.coordinators || []).map(cleanCoordinator)
    const peopleChanged = (
      !samePeople(nextMembers, prevMembers, MEMBER_KEYS)
      || !samePeople(nextCoordinators, prevCoordinators, COORDINATOR_KEYS)
    )
    const fieldsChanged = Object.keys(fields).length > 0

    if (!fieldsChanged && !peopleChanged && (registration.missing || []).length > 0) {
      const missingText = (registration.missing || []).join(', ')
      setError(`Completează datele lipsă: ${missingText}.`)
      if (progress?.firstIncomplete) scrollToSection(progress.firstIncomplete)
      return
    }

    setBusy(true)
    let latest = registration
    try {
      if (fieldsChanged) {
        latest = await withTurnstile(registrationCheck, (turnstile_token) => api('/api/me/registration', {
          method: 'PUT',
          body: { ...fields, turnstile_token },
        }))
      }
      if (peopleChanged) {
        latest = await withTurnstile(peopleCheck, (turnstile_token) => api('/api/me/registration/people', {
          method: 'PUT',
          body: { members: nextMembers, coordinators: nextCoordinators, turnstile_token },
        }))
      }
      if (!(latest.missing || []).length && latest.content_status === 'draft') {
        latest = await withTurnstile(submitCheck, (turnstile_token) => api('/api/me/registration/submit', {
          method: 'POST',
          body: { turnstile_token },
        }))
      }
      setRegistration(latest)
      setDraft(seed(latest))
      onSaved(latest.missing || [])
      if ((latest.missing || []).length > 0) {
        setNotice(`Salvat. Mai lipsesc: ${latest.missing.join(', ')}.`)
      }
    } catch (err) {
      setError(readable(err))
      if (latest !== registration) {
        setRegistration(latest)
        setDraft((current) => ({
          ...seed(latest),
          members: current.members,
          coordinators: current.coordinators,
        }))
        onSaved(latest.missing || [])
      }
    } finally {
      setBusy(false)
    }
  }

  const primaryLabel = busy
    ? 'se salvează…'
    : progress?.ready && registration?.content_status === 'draft'
      ? 'salvează și trimite'
      : 'salvează'

  return createPortal(
    <div
      className="repair-backdrop"
      onClick={() => {
        if (!busy) onClose()
      }}
    >
      <form
        className="repair-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="repair-title"
        noValidate
        onClick={(event) => event.stopPropagation()}
        onSubmit={save}
      >
        <header className="repair-header">
          <h2 id="repair-title" className="repair-title">datele echipei</h2>
          <button
            type="button"
            className="repair-close"
            onClick={onClose}
            disabled={busy}
            aria-label="Închide"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6L18 18M18 6L6 18" />
            </svg>
          </button>
        </header>

        {loading ? (
          <div className="repair-state">Se încarcă datele înscrierii…</div>
        ) : !draft ? (
          <div className="repair-state">
            <p className="form-error" role="alert">{error || 'Datele nu au putut fi încărcate.'}</p>
          </div>
        ) : (
          <div className="repair-workspace">
            <nav className="repair-rail" aria-label="Secțiuni formular">
              {progress?.sections.map((section) => (
                <button
                  key={section.id}
                  type="button"
                  className={[
                    'repair-rail-item',
                    activeSection === section.id ? 'is-active' : '',
                    section.complete ? 'is-complete' : 'is-missing',
                  ].filter(Boolean).join(' ')}
                  aria-current={activeSection === section.id ? 'location' : undefined}
                  onClick={() => scrollToSection(section.id)}
                >
                  <span>{section.label}</span>
                  <span className="repair-rail-count">{section.count}</span>
                </button>
              ))}
            </nav>

            <div className="repair-body" ref={bodyRef}>
              {!canEdit ? (
                <p className="form-error" role="alert">Perioada de editare a înscrierii s-a încheiat.</p>
              ) : null}

              <div
                className="repair-section"
                ref={(node) => { sectionRefs.current.webtoon = node }}
              >
                <div className="repair-section-head">
                  <h3>webtoon</h3>
                </div>
                <div className="repair-grid">
                  <label className={['repair-field', !progress?.flags.titleOk ? 'is-needed' : ''].filter(Boolean).join(' ')}>
                    <span>titlu</span>
                    <input
                      value={draft.title}
                      onChange={(event) => patchField('title', event.target.value)}
                      maxLength={100}
                      placeholder="Titlul webtoon-ului"
                      disabled={!canEdit}
                    />
                  </label>
                  <label className={['repair-field', !progress?.flags.categoryOk ? 'is-needed' : ''].filter(Boolean).join(' ')}>
                    <span>secțiune</span>
                    <select
                      value={draft.category_id}
                      onChange={(event) => patchField('category_id', event.target.value)}
                      disabled={!canEdit}
                    >
                      <option value="">alege secțiunea</option>
                      {categories.map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.section_label} — {category.subsection_label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>

              <div
                className="repair-section"
                ref={(node) => { sectionRefs.current.unitate = node }}
              >
                <div className="repair-section-head">
                  <h3>unitatea principală</h3>
                </div>
                <div className="repair-grid">
                  <label className={['repair-field', 'is-full', !progress?.flags.unitNameOk ? 'is-needed' : ''].filter(Boolean).join(' ')}>
                    <span>unitate</span>
                    <input
                      value={draft.primary_unit_name}
                      onChange={(event) => patchField('primary_unit_name', event.target.value)}
                      maxLength={200}
                      disabled={!canEdit}
                    />
                  </label>
                  <label className={['repair-field', !progress?.flags.localityOk ? 'is-needed' : ''].filter(Boolean).join(' ')}>
                    <span>localitate</span>
                    <input
                      value={draft.primary_locality}
                      onChange={(event) => patchField('primary_locality', event.target.value)}
                      maxLength={200}
                      disabled={!canEdit}
                    />
                  </label>
                  <label className={['repair-field', !progress?.flags.countyOk ? 'is-needed' : ''].filter(Boolean).join(' ')}>
                    <span>județ</span>
                    <input
                      value={draft.primary_county}
                      onChange={(event) => patchField('primary_county', event.target.value)}
                      maxLength={200}
                      disabled={!canEdit}
                    />
                  </label>
                  <label className={['repair-field', 'is-full', !progress?.flags.unitTypeOk ? 'is-needed' : ''].filter(Boolean).join(' ')}>
                    <span>tipul unității</span>
                    <select
                      value={draft.unit_type}
                      onChange={(event) => patchField('unit_type', event.target.value)}
                      disabled={!canEdit}
                    >
                      <option value="">alege tipul</option>
                      {UNIT_TYPES.map((item) => (
                        <option key={item.value} value={item.value}>{item.label}</option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>

              <div
                className="repair-section"
                ref={(node) => { sectionRefs.current.membri = node }}
              >
                <div className="repair-section-head">
                  <h3>membri</h3>
                  <span className={['repair-count', !progress?.flags.membersOk ? 'is-missing' : ''].filter(Boolean).join(' ')}>
                    {progress?.completeMembers < 2
                      ? `${progress?.completeMembers} / 2–6`
                      : `${progress?.completeMembers} / 6`}
                  </span>
                </div>

                {draft.members.map((member, index) => (
                  <div className="repair-entry" key={member._key}>
                    <div className="repair-entry-head">
                      <h4>membru {index + 1}</h4>
                      {canEdit && draft.members.length > 1 ? (
                        <button
                          type="button"
                          className="repair-action"
                          onClick={() => removeMember(index)}
                        >
                          scoate
                        </button>
                      ) : null}
                    </div>
                    <div className="repair-grid">
                      <label className="repair-field">
                        <span>nume și prenume</span>
                        <input
                          data-row-first={member._key}
                          value={member.full_name}
                          onChange={(event) => patchRow('members', index, 'full_name', event.target.value)}
                          maxLength={200}
                          disabled={!canEdit}
                        />
                      </label>
                      <label className="repair-field">
                        <span>clasă</span>
                        <input
                          value={member.school_class}
                          onChange={(event) => patchRow('members', index, 'school_class', event.target.value)}
                          maxLength={50}
                          disabled={!canEdit}
                        />
                      </label>
                      <label className="repair-field">
                        <span>unitate</span>
                        <input
                          value={member.unit_name}
                          onChange={(event) => patchRow('members', index, 'unit_name', event.target.value)}
                          maxLength={200}
                          disabled={!canEdit}
                        />
                      </label>
                      <label className="repair-field">
                        <span>localitate</span>
                        <input
                          value={member.locality}
                          onChange={(event) => patchRow('members', index, 'locality', event.target.value)}
                          maxLength={200}
                          disabled={!canEdit}
                        />
                      </label>
                    </div>
                  </div>
                ))}

                {canEdit && draft.members.length < 6 ? (
                  <button type="button" className="repair-add" onClick={addMember}>
                    adaugă membru
                  </button>
                ) : null}
              </div>

              <div
                className="repair-section"
                ref={(node) => { sectionRefs.current.coordonatori = node }}
              >
                <div className="repair-section-head">
                  <h3>coordonatori</h3>
                  <span className={['repair-count', !progress?.flags.coordinatorsOk ? 'is-missing' : ''].filter(Boolean).join(' ')}>
                    {progress?.completeCoordinators < 1
                      ? `${progress?.completeCoordinators} / 1–2`
                      : `${progress?.completeCoordinators} / 2`}
                  </span>
                </div>

                {draft.coordinators.map((coordinator, index) => (
                  <div className="repair-entry" key={coordinator._key}>
                    <div className="repair-entry-head">
                      <h4>coordonator {index + 1}</h4>
                      {canEdit && draft.coordinators.length > 1 ? (
                        <button
                          type="button"
                          className="repair-action"
                          onClick={() => removeCoordinator(index)}
                        >
                          scoate
                        </button>
                      ) : null}
                    </div>
                    <div className="repair-grid">
                      <label className="repair-field is-full">
                        <span>nume și prenume</span>
                        <input
                          data-row-first={coordinator._key}
                          value={coordinator.full_name}
                          onChange={(event) => patchRow('coordinators', index, 'full_name', event.target.value)}
                          maxLength={200}
                          disabled={!canEdit}
                        />
                      </label>
                      <label className="repair-field">
                        <span>email</span>
                        <input
                          type="email"
                          value={coordinator.email}
                          onChange={(event) => patchRow('coordinators', index, 'email', event.target.value)}
                          maxLength={320}
                          disabled={!canEdit}
                        />
                      </label>
                      <label className="repair-field">
                        <span>telefon</span>
                        <input
                          value={coordinator.phone}
                          onChange={(event) => patchRow('coordinators', index, 'phone', event.target.value)}
                          placeholder="07xxxxxxxx"
                          maxLength={24}
                          disabled={!canEdit}
                        />
                      </label>
                    </div>
                  </div>
                ))}

                {canEdit && draft.coordinators.length < 2 ? (
                  <button type="button" className="repair-add" onClick={addCoordinator}>
                    adaugă coordonator
                  </button>
                ) : null}
              </div>

              <div
                className="repair-section"
                ref={(node) => { sectionRefs.current.acorduri = node }}
              >
                <div className="repair-section-head">
                  <h3>acorduri</h3>
                </div>
                <div className="repair-checks">
                  <label className="repair-check">
                    <input
                      type="checkbox"
                      checked={Boolean(draft.gdpr_consent)}
                      onChange={(event) => patchField('gdpr_consent', event.target.checked)}
                      disabled={!canEdit}
                    />
                    <span>Sunt de acord cu prelucrarea datelor pentru înscrierea în concurs.</span>
                  </label>
                  <label className="repair-check">
                    <input
                      type="checkbox"
                      checked={Boolean(draft.partnership_ack)}
                      onChange={(event) => patchField('partnership_ack', event.target.checked)}
                      disabled={!canEdit}
                    />
                    <span>Confirm că unitatea participă pe baza parteneriatului cu organizatorul.</span>
                  </label>
                </div>
              </div>

              <div className="turnstile-group">
                <div ref={registrationCheck.containerRef} className="turnstile" />
                <div ref={peopleCheck.containerRef} className="turnstile" />
                <div ref={submitCheck.containerRef} className="turnstile" />
              </div>
            </div>
          </div>
        )}

        <footer className="repair-footer">
          <div className="repair-feedback" aria-live="polite">
            {error ? <p className="repair-error" role="alert">{error}</p> : null}
            {!error && notice ? <p className="repair-notice">{notice}</p> : null}
          </div>
          <div className="repair-footer-actions">
            <button
              type="button"
              className="repair-cancel"
              onClick={onClose}
              disabled={busy}
            >
              închide
            </button>
            <button
              type="submit"
              className="repair-save"
              disabled={busy || !draft || !canEdit}
            >
              {primaryLabel}
            </button>
          </div>
        </footer>
      </form>
    </div>,
    document.body,
  )
}
