import { useEffect, useMemo, useRef, useState } from 'react'
import { writeSignedIn } from '../session.js'
import { useTurnstile, withTurnstile } from '../turnstile.js'
import './Inscriere.css'

const UNIT_TYPES = [
  { value: 'scoala', label: 'Școală' },
  { value: 'club', label: 'Club' },
  { value: 'palat', label: 'Palat' },
  { value: 'centru_excelenta', label: 'Centru de Excelență' },
]

const SECTION_IDS = ['cont', 'webtoon', 'unitate', 'membri', 'coordonatori', 'acorduri']
const MEMBER_KEYS = ['full_name', 'unit_name', 'locality', 'school_class']
const COORDINATOR_KEYS = ['full_name', 'email', 'phone']

let rowSeq = 0
function nextKey() {
  rowSeq += 1
  return `signup-row-${rowSeq}`
}

function emptyMember() {
  return { _key: nextKey(), full_name: '', unit_name: '', locality: '', school_class: '' }
}

function emptyCoordinator() {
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

function hasAnyValue(row, keys) {
  return keys.some((key) => (row[key] || '').trim() !== '')
}

function isCompleteRow(row, keys) {
  return keys.every((key) => (row[key] || '').trim() !== '')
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
    const message = typeof detail === 'string'
      ? detail
      : 'API-ul nu răspunde. Pornește backend-ul și reîncarcă pagina.'
    const error = new Error(message)
    error.code = data && data.code
    throw error
  }
  return data
}

function computeProgress(draft) {
  const emailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(draft.email.trim())
  const passwordOk = draft.password.length >= 8
  const confirmOk = passwordOk && draft.confirm === draft.password
  const contCount = (emailOk ? 1 : 0) + (passwordOk ? 1 : 0) + (confirmOk ? 1 : 0)

  const titleOk = draft.title.trim().length >= 3 && draft.title.trim().length <= 100
  const categoryOk = Boolean(draft.category_id)
  const webtoonCount = (titleOk ? 1 : 0) + (categoryOk ? 1 : 0)

  const unitNameOk = draft.primary_unit_name.trim().length > 0
  const localityOk = draft.primary_locality.trim().length > 0
  const countyOk = draft.primary_county.trim().length > 0
  const unitTypeOk = Boolean(draft.unit_type)
  const unitCount = (unitNameOk ? 1 : 0) + (localityOk ? 1 : 0) + (countyOk ? 1 : 0) + (unitTypeOk ? 1 : 0)

  const filledMembers = draft.members.filter((row) => hasAnyValue(row, MEMBER_KEYS))
  const completeMembers = filledMembers.filter((row) => isCompleteRow(row, MEMBER_KEYS)).length
  const partialMembers = filledMembers.length - completeMembers
  const membersOk = completeMembers >= 2 && completeMembers <= 6 && partialMembers === 0

  const filledCoordinators = draft.coordinators.filter((row) => hasAnyValue(row, COORDINATOR_KEYS))
  const completeCoordinators = filledCoordinators.filter((row) => isCompleteRow(row, COORDINATOR_KEYS)).length
  const partialCoordinators = filledCoordinators.length - completeCoordinators
  const coordinatorsOk = completeCoordinators >= 1 && completeCoordinators <= 2 && partialCoordinators === 0

  const gdprOk = Boolean(draft.gdpr)
  const partnershipOk = Boolean(draft.partnership)
  const agreementsCount = (gdprOk ? 1 : 0) + (partnershipOk ? 1 : 0)

  const sections = [
    {
      id: 'cont',
      label: 'cont',
      count: `${contCount}/3`,
      complete: emailOk && passwordOk && confirmOk,
      required: true,
    },
    {
      id: 'webtoon',
      label: 'webtoon',
      count: `${webtoonCount}/2`,
      complete: titleOk && categoryOk,
      required: false,
    },
    {
      id: 'unitate',
      label: 'unitate',
      count: `${unitCount}/4`,
      complete: unitNameOk && localityOk && countyOk && unitTypeOk,
      required: false,
    },
    {
      id: 'membri',
      label: 'membri',
      count: completeMembers < 2 ? `${completeMembers}/2–6` : `${completeMembers}/6`,
      complete: membersOk,
      required: false,
    },
    {
      id: 'coordonatori',
      label: 'coordonatori',
      count: completeCoordinators < 1 ? `${completeCoordinators}/1–2` : `${completeCoordinators}/2`,
      complete: coordinatorsOk,
      required: false,
    },
    {
      id: 'acorduri',
      label: 'acorduri',
      count: `${agreementsCount}/2`,
      complete: gdprOk && partnershipOk,
      required: false,
    },
  ]

  return {
    sections,
    completeMembers,
    completeCoordinators,
    fullRegistrationReady: sections.every((section) => section.complete),
    flags: {
      emailOk,
      passwordOk,
      confirmOk,
      membersOk,
      coordinatorsOk,
    },
  }
}

export default function Inscriere({ onBack, onEnter }) {
  const [edition, setEdition] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [busy, setBusy] = useState(false)
  const [activeSection, setActiveSection] = useState('cont')
  const [draft, setDraft] = useState(() => ({
    email: '',
    password: '',
    confirm: '',
    title: '',
    category_id: '',
    primary_unit_name: '',
    primary_locality: '',
    primary_county: '',
    unit_type: '',
    gdpr: false,
    partnership: false,
    members: [emptyMember(), emptyMember()],
    coordinators: [emptyCoordinator()],
  }))

  const signedUpEmailRef = useRef('')
  const formRef = useRef(null)
  const sectionRefs = useRef({})
  const pendingFocusRef = useRef('')
  const scrollLockUntilRef = useRef(0)

  const signupCheck = useTurnstile('signup')
  const loginCheck = useTurnstile('login')
  const registrationCheck = useTurnstile('registration')
  const peopleCheck = useTurnstile('people')
  const submitCheck = useTurnstile('registration-submit')

  useEffect(() => {
    let cancelled = false
    api('/api/edition')
      .then((data) => {
        if (!cancelled) setEdition(data)
      })
      .catch((err) => {
        if (!cancelled) setLoadError(readable(err))
      })
    return () => {
      cancelled = true
    }
  }, [])

  const categories = useMemo(
    () => (edition?.categories || []).filter((category) => category.active !== false),
    [edition],
  )

  const progress = useMemo(() => computeProgress(draft), [draft])

  const scrollToSection = (id) => {
    const target = sectionRefs.current[id]
    setActiveSection(id)
    if (!target) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    scrollLockUntilRef.current = Date.now() + (reduced ? 120 : 480)
    const top = Math.max(0, window.scrollY + target.getBoundingClientRect().top - 104)
    window.scrollTo({ top, behavior: reduced ? 'auto' : 'smooth' })
  }

  useEffect(() => {
    if (done) return undefined
    const onScroll = () => {
      if (Date.now() < scrollLockUntilRef.current) return
      const atBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 16
      if (atBottom) {
        setActiveSection(SECTION_IDS[SECTION_IDS.length - 1])
        return
      }
      let current = SECTION_IDS[0]
      for (const id of SECTION_IDS) {
        const node = sectionRefs.current[id]
        if (!node) continue
        if (node.getBoundingClientRect().top <= 148) current = id
      }
      setActiveSection(current)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [done])

  useEffect(() => {
    const key = pendingFocusRef.current
    if (!key) return
    pendingFocusRef.current = ''
    const el = formRef.current?.querySelector(`[data-row-first="${key}"]`)
    if (el) {
      el.focus()
      el.scrollIntoView({
        block: 'nearest',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      })
    }
  }, [draft.members.length, draft.coordinators.length])

  const patchField = (key, value) => {
    setError('')
    setDraft((current) => ({ ...current, [key]: value }))
  }

  const patchRow = (listKey, index, field, value) => {
    setError('')
    setDraft((current) => ({
      ...current,
      [listKey]: current[listKey].map((row, i) => (i === index ? { ...row, [field]: value } : row)),
    }))
  }

  const addMember = () => {
    setError('')
    const row = emptyMember()
    pendingFocusRef.current = row._key
    setDraft((current) => {
      if (current.members.length >= 6) return current
      return { ...current, members: [...current.members, row] }
    })
  }

  const removeMember = (index) => {
    setError('')
    setDraft((current) => {
      if (current.members.length <= 1) return current
      return { ...current, members: current.members.filter((_, i) => i !== index) }
    })
  }

  const addCoordinator = () => {
    setError('')
    const row = emptyCoordinator()
    pendingFocusRef.current = row._key
    setDraft((current) => {
      if (current.coordinators.length >= 2) return current
      return { ...current, coordinators: [...current.coordinators, row] }
    })
  }

  const removeCoordinator = (index) => {
    setError('')
    setDraft((current) => {
      if (current.coordinators.length <= 1) return current
      return { ...current, coordinators: current.coordinators.filter((_, i) => i !== index) }
    })
  }

  const submit = async (event) => {
    event.preventDefault()
    if (busy) return
    setError('')

    const email = draft.email.trim()
    const { password, confirm } = draft
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      setError('Introdu o adresă de email validă.')
      scrollToSection('cont')
      return
    }
    if (password.length < 8) {
      setError('Parola trebuie să aibă cel puțin 8 caractere.')
      scrollToSection('cont')
      return
    }
    if (password !== confirm) {
      setError('Parolele nu coincid.')
      scrollToSection('cont')
      return
    }

    const title = draft.title.trim()
    if (title && (title.length < 3 || title.length > 100)) {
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

    const people = filledMembers.map(cleanMember)
    const teachers = filledCoordinators.map(cleanCoordinator)

    const fields = {}
    const categoryId = draft.category_id.trim()
    const primaryUnitName = draft.primary_unit_name.trim()
    const primaryLocality = draft.primary_locality.trim()
    const primaryCounty = draft.primary_county.trim()
    const unitType = draft.unit_type.trim()
    if (title) fields.title = title
    if (categoryId) fields.category_id = categoryId
    if (primaryUnitName) fields.primary_unit_name = primaryUnitName
    if (primaryLocality) fields.primary_locality = primaryLocality
    if (primaryCounty) fields.primary_county = primaryCounty
    if (unitType) fields.unit_type = unitType
    if (draft.gdpr) fields.gdpr_consent = true
    if (draft.partnership) fields.partnership_ack = true

    const normalizedEmail = email.toLowerCase()
    setBusy(true)
    try {
      if (signedUpEmailRef.current !== normalizedEmail) {
        await withTurnstile(signupCheck, (turnstile_token) => api('/api/auth/signup', {
          method: 'POST',
          body: { email, password, turnstile_token },
        }))
        await withTurnstile(loginCheck, (turnstile_token) => api('/api/auth/login', {
          method: 'POST',
          body: { email, password, turnstile_token },
        }))
        signedUpEmailRef.current = normalizedEmail
        writeSignedIn(true)
      }
      let latest = null
      if (Object.keys(fields).length) {
        latest = await withTurnstile(registrationCheck, (turnstile_token) => api('/api/me/registration', {
          method: 'PUT',
          body: { ...fields, turnstile_token },
        }))
      }
      if (people.length || teachers.length) {
        latest = await withTurnstile(peopleCheck, (turnstile_token) => api('/api/me/registration/people', {
          method: 'PUT',
          body: { members: people, coordinators: teachers, turnstile_token },
        }))
      }
      if (latest && Array.isArray(latest.missing) && latest.missing.length === 0) {
        await withTurnstile(submitCheck, (turnstile_token) => api('/api/me/registration/submit', {
          method: 'POST',
          body: { turnstile_token },
        }))
        setDone('submitted')
      } else {
        setDone('draft')
      }
    } catch (err) {
      setError(readable(err))
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <main className="page signup-page">
        <header className="signup-head">
          <h1>cont creat</h1>
          <p className="lede">
            {done === 'submitted'
              ? 'Echipa este înscrisă. Confirmarea ajunge pe emailul contului.'
              : 'Contul a fost creat. Poți completa restul datelor echipei din platformă înainte de închiderea înscrierilor.'}
          </p>
        </header>
        <div className="signup-actions">
          {onEnter ? (
            <button type="button" className="signup-submit" onClick={onEnter}>
              intră în platformă
            </button>
          ) : null}
          <button type="button" className="signup-back" onClick={onBack}>
            înapoi
          </button>
        </div>
      </main>
    )
  }

  const submitLabel = busy
    ? 'se trimite…'
    : progress.fullRegistrationReady
      ? 'creează și înscrie'
      : 'creează contul'

  return (
    <main className="page signup-page">
      <header className="signup-head">
        <h1>creează cont</h1>
        <p className="lede">
          {edition
            ? `Ediția ${edition.year_label}. ${edition.theme}`
            : 'Cont de echipă și înscriere pentru ediția deschisă.'}
        </p>
      </header>

      {loadError ? <p className="form-error" role="alert">{loadError}</p> : null}

      <div className="signup-workspace">
        <nav className="signup-rail" aria-label="Secțiuni înscriere">
          {progress.sections.map((section) => (
            <button
              key={section.id}
              type="button"
              className={[
                'signup-rail-item',
                activeSection === section.id ? 'is-active' : '',
                section.complete ? 'is-complete' : section.required ? 'is-needed' : '',
              ].filter(Boolean).join(' ')}
              aria-current={activeSection === section.id ? 'location' : undefined}
              onClick={() => scrollToSection(section.id)}
            >
              <span>{section.label}</span>
              <span className="signup-rail-count">{section.count}</span>
            </button>
          ))}
        </nav>

        <form className="signup-form" ref={formRef} onSubmit={submit} noValidate>
          <div className="signup-section" ref={(node) => { sectionRefs.current.cont = node }}>
            <div className="signup-section-head">
              <h2>cont</h2>
            </div>
            <p className="signup-note">
              Doar emailul și parola sunt obligatorii acum. Restul datelor pot fi completate mai târziu din cont.
            </p>
            <div className="signup-grid">
              <label className={['signup-field', 'is-full', !progress.flags.emailOk ? 'is-needed' : ''].filter(Boolean).join(' ')}>
                <span>email</span>
                <input
                  type="email"
                  name="email"
                  autoComplete="email"
                  placeholder="nume@exemplu.ro"
                  value={draft.email}
                  onChange={(event) => patchField('email', event.target.value)}
                  required
                />
              </label>
              <label className={['signup-field', !progress.flags.passwordOk ? 'is-needed' : ''].filter(Boolean).join(' ')}>
                <span>parolă</span>
                <input
                  type="password"
                  name="password"
                  minLength={8}
                  autoComplete="new-password"
                  value={draft.password}
                  onChange={(event) => patchField('password', event.target.value)}
                  required
                />
              </label>
              <label className={['signup-field', !progress.flags.confirmOk ? 'is-needed' : ''].filter(Boolean).join(' ')}>
                <span>confirmă parola</span>
                <input
                  type="password"
                  name="confirm"
                  minLength={8}
                  autoComplete="new-password"
                  value={draft.confirm}
                  onChange={(event) => patchField('confirm', event.target.value)}
                  required
                />
              </label>
            </div>
          </div>

          <div className="signup-section" ref={(node) => { sectionRefs.current.webtoon = node }}>
            <div className="signup-section-head">
              <h2>webtoon</h2>
            </div>
            <div className="signup-grid">
              <label className="signup-field">
                <span>titlu</span>
                <input
                  name="title"
                  minLength={3}
                  maxLength={100}
                  placeholder="Titlul webtoon-ului"
                  value={draft.title}
                  onChange={(event) => patchField('title', event.target.value)}
                />
              </label>
              <label className="signup-field">
                <span>secțiune</span>
                <select
                  name="category_id"
                  value={draft.category_id}
                  onChange={(event) => patchField('category_id', event.target.value)}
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

          <div className="signup-section" ref={(node) => { sectionRefs.current.unitate = node }}>
            <div className="signup-section-head">
              <h2>unitatea principală</h2>
            </div>
            <div className="signup-grid">
              <label className="signup-field is-full">
                <span>unitate</span>
                <input
                  name="primary_unit_name"
                  maxLength={200}
                  value={draft.primary_unit_name}
                  onChange={(event) => patchField('primary_unit_name', event.target.value)}
                />
              </label>
              <label className="signup-field">
                <span>localitate</span>
                <input
                  name="primary_locality"
                  maxLength={200}
                  value={draft.primary_locality}
                  onChange={(event) => patchField('primary_locality', event.target.value)}
                />
              </label>
              <label className="signup-field">
                <span>județ</span>
                <input
                  name="primary_county"
                  maxLength={200}
                  value={draft.primary_county}
                  onChange={(event) => patchField('primary_county', event.target.value)}
                />
              </label>
              <label className="signup-field is-full">
                <span>tipul unității</span>
                <select
                  name="unit_type"
                  value={draft.unit_type}
                  onChange={(event) => patchField('unit_type', event.target.value)}
                >
                  <option value="">alege tipul</option>
                  {UNIT_TYPES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div className="signup-section" ref={(node) => { sectionRefs.current.membri = node }}>
            <div className="signup-section-head">
              <h2>membri</h2>
              <span className="signup-count">
                {progress.completeMembers < 2
                  ? `${progress.completeMembers} / 2–6`
                  : `${progress.completeMembers} / 6`}
              </span>
            </div>

            {draft.members.map((member, index) => (
              <div className="signup-entry" key={member._key}>
                <div className="signup-entry-head">
                  <h3>membru {index + 1}</h3>
                  {draft.members.length > 1 ? (
                    <button
                      type="button"
                      className="signup-action"
                      onClick={() => removeMember(index)}
                    >
                      scoate
                    </button>
                  ) : null}
                </div>
                <div className="signup-grid">
                  <label className="signup-field">
                    <span>nume și prenume</span>
                    <input
                      data-row-first={member._key}
                      value={member.full_name}
                      onChange={(event) => patchRow('members', index, 'full_name', event.target.value)}
                      maxLength={200}
                    />
                  </label>
                  <label className="signup-field">
                    <span>clasă</span>
                    <input
                      value={member.school_class}
                      onChange={(event) => patchRow('members', index, 'school_class', event.target.value)}
                      maxLength={50}
                    />
                  </label>
                  <label className="signup-field">
                    <span>unitate</span>
                    <input
                      value={member.unit_name}
                      onChange={(event) => patchRow('members', index, 'unit_name', event.target.value)}
                      maxLength={200}
                    />
                  </label>
                  <label className="signup-field">
                    <span>localitate</span>
                    <input
                      value={member.locality}
                      onChange={(event) => patchRow('members', index, 'locality', event.target.value)}
                      maxLength={200}
                    />
                  </label>
                </div>
              </div>
            ))}

            {draft.members.length < 6 ? (
              <button type="button" className="signup-add" onClick={addMember}>
                adaugă membru
              </button>
            ) : null}
          </div>

          <div className="signup-section" ref={(node) => { sectionRefs.current.coordonatori = node }}>
            <div className="signup-section-head">
              <h2>coordonatori</h2>
              <span className="signup-count">
                {progress.completeCoordinators < 1
                  ? `${progress.completeCoordinators} / 1–2`
                  : `${progress.completeCoordinators} / 2`}
              </span>
            </div>

            {draft.coordinators.map((coordinator, index) => (
              <div className="signup-entry" key={coordinator._key}>
                <div className="signup-entry-head">
                  <h3>coordonator {index + 1}</h3>
                  {draft.coordinators.length > 1 ? (
                    <button
                      type="button"
                      className="signup-action"
                      onClick={() => removeCoordinator(index)}
                    >
                      scoate
                    </button>
                  ) : null}
                </div>
                <div className="signup-grid">
                  <label className="signup-field is-full">
                    <span>nume și prenume</span>
                    <input
                      data-row-first={coordinator._key}
                      value={coordinator.full_name}
                      onChange={(event) => patchRow('coordinators', index, 'full_name', event.target.value)}
                      maxLength={200}
                    />
                  </label>
                  <label className="signup-field">
                    <span>email</span>
                    <input
                      type="email"
                      value={coordinator.email}
                      onChange={(event) => patchRow('coordinators', index, 'email', event.target.value)}
                      maxLength={320}
                    />
                  </label>
                  <label className="signup-field">
                    <span>telefon</span>
                    <input
                      value={coordinator.phone}
                      onChange={(event) => patchRow('coordinators', index, 'phone', event.target.value)}
                      placeholder="07xxxxxxxx"
                      maxLength={24}
                    />
                  </label>
                </div>
              </div>
            ))}

            {draft.coordinators.length < 2 ? (
              <button type="button" className="signup-add" onClick={addCoordinator}>
                adaugă coordonator
              </button>
            ) : null}
          </div>

          <div className="signup-section" ref={(node) => { sectionRefs.current.acorduri = node }}>
            <div className="signup-section-head">
              <h2>acorduri</h2>
            </div>
            <div className="signup-checks">
              <label className="signup-check">
                <input
                  type="checkbox"
                  name="gdpr"
                  checked={draft.gdpr}
                  onChange={(event) => patchField('gdpr', event.target.checked)}
                />
                <span>Sunt de acord cu prelucrarea datelor pentru înscrierea în concurs.</span>
              </label>
              <label className="signup-check">
                <input
                  type="checkbox"
                  name="partnership"
                  checked={draft.partnership}
                  onChange={(event) => patchField('partnership', event.target.checked)}
                />
                <span>Confirm că unitatea participă pe baza parteneriatului cu organizatorul.</span>
              </label>
            </div>
          </div>

          {error ? <p className="signup-error" role="alert">{error}</p> : null}

          <div className="turnstile-group">
            <div ref={signupCheck.containerRef} className="turnstile" />
            <div ref={loginCheck.containerRef} className="turnstile" />
            <div ref={registrationCheck.containerRef} className="turnstile" />
            <div ref={peopleCheck.containerRef} className="turnstile" />
            <div ref={submitCheck.containerRef} className="turnstile" />
          </div>

          <div className="signup-actions">
            <button type="submit" className="signup-submit" disabled={busy || !edition}>
              {submitLabel}
            </button>
            <button type="button" className="signup-back" onClick={onBack} disabled={busy}>
              înapoi
            </button>
          </div>
        </form>
      </div>
    </main>
  )
}
