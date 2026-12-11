import { useEffect, useRef, useState } from 'react'

import { writeSignedIn } from '../session.js'
import { useTurnstile, withTurnstile } from '../turnstile.js'

const emptyMember = () => ({ full_name: '', unit_name: '', locality: '', school_class: '' })
const emptyCoordinator = () => ({ full_name: '', email: '', phone: '' })

const UNIT_TYPES = [
  { value: 'scoala', label: 'Școală' },
  { value: 'club', label: 'Club' },
  { value: 'palat', label: 'Palat' },
  { value: 'centru_excelenta', label: 'Centru de Excelență' },
]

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

function filledPeople(rows) {
  return rows.filter((row) => Object.values(row).some((value) => value.trim() !== ''))
}

function hasPartialPerson(rows) {
  return rows.some((row) => Object.values(row).some((value) => value.trim() === ''))
}

export default function Inscriere({ onBack, onEnter }) {
  const [edition, setEdition] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [busy, setBusy] = useState(false)
  const [members, setMembers] = useState([emptyMember(), emptyMember()])
  const [coordinators, setCoordinators] = useState([emptyCoordinator()])
  const signedUpEmailRef = useRef('')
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

  const patchMember = (index, key, value) => {
    setMembers((rows) => rows.map((row, i) => (i === index ? { ...row, [key]: value } : row)))
  }

  const patchCoordinator = (index, key, value) => {
    setCoordinators((rows) => rows.map((row, i) => (i === index ? { ...row, [key]: value } : row)))
  }

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') || '')
    const password = String(form.get('password') || '')
    const confirm = String(form.get('confirm') || '')
    if (password !== confirm) {
      setError('Parolele nu coincid.')
      return
    }
    const people = filledPeople(members)
    const teachers = filledPeople(coordinators)
    if (people.length > 6) {
      setError('Echipa poate avea cel mult 6 membri.')
      return
    }
    if (hasPartialPerson(people)) {
      setError('Pentru fiecare membru adăugat, completează numele, unitatea, localitatea și clasa.')
      return
    }
    if (teachers.length > 2) {
      setError('Echipa poate avea cel mult 2 profesori coordonatori.')
      return
    }
    if (hasPartialPerson(teachers)) {
      setError('Pentru fiecare coordonator adăugat, completează numele, emailul și telefonul.')
      return
    }

    const fields = {}
    const title = String(form.get('title') || '').trim()
    const categoryId = String(form.get('category_id') || '').trim()
    const primaryUnitName = String(form.get('primary_unit_name') || '').trim()
    const primaryLocality = String(form.get('primary_locality') || '').trim()
    const primaryCounty = String(form.get('primary_county') || '').trim()
    const unitType = String(form.get('unit_type') || '').trim()
    if (title) fields.title = title
    if (categoryId) fields.category_id = categoryId
    if (primaryUnitName) fields.primary_unit_name = primaryUnitName
    if (primaryLocality) fields.primary_locality = primaryLocality
    if (primaryCounty) fields.primary_county = primaryCounty
    if (unitType) fields.unit_type = unitType
    if (form.get('gdpr')) fields.gdpr_consent = true
    if (form.get('partnership')) fields.partnership_ack = true

    const normalizedEmail = email.trim().toLowerCase()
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
        <header className="hero">
          <h1>cont creat</h1>
          <p className="lede">
            {done === 'submitted'
              ? 'Echipa este înscrisă. Confirmarea ajunge pe emailul contului.'
              : 'Contul a fost creat. Poți completa restul datelor echipei din platformă înainte de închiderea înscrierilor.'}
          </p>
        </header>
        <section className="actions">
          {onEnter ? (
            <button type="button" className="text-btn" onClick={onEnter}>
              intră în platformă
            </button>
          ) : null}
          <button type="button" className="text-btn" onClick={onBack}>
            înapoi
          </button>
        </section>
      </main>
    )
  }

  return (
    <main className="page signup-page">
      <header className="hero">
        <h1>creează cont</h1>
        <p className="lede">
          {edition
            ? `Ediția ${edition.year_label}. ${edition.theme}`
            : 'Cont de echipă și înscriere pentru ediția deschisă.'}
        </p>
      </header>

      <section>
        {loadError ? <p className="form-error">{loadError}</p> : null}
        <form className="form wide signup-form" onSubmit={submit}>
          <h2>cont</h2>
          <p className="form-note">Doar emailul și parola sunt obligatorii acum. Restul datelor pot fi completate mai târziu din cont.</p>
          <label className="field">
            <span>email</span>
            <input type="email" name="email" required autoComplete="email" placeholder="nume@exemplu.ro" />
          </label>
          <label className="field">
            <span>parolă</span>
            <input type="password" name="password" required minLength={8} autoComplete="new-password" />
          </label>
          <label className="field">
            <span>confirmă parola</span>
            <input type="password" name="confirm" required minLength={8} autoComplete="new-password" />
          </label>

          <h2>webtoon</h2>
          <label className="field">
            <span>titlu</span>
            <input name="title" minLength={3} maxLength={100} placeholder="Titlul webtoon-ului" />
          </label>
          <label className="field">
            <span>secțiune</span>
            <select name="category_id" defaultValue="">
              <option value="">
                alege secțiunea
              </option>
              {(edition?.categories || []).map((category) => (
                <option key={category.id} value={category.id}>
                  {category.section_label} — {category.subsection_label}
                </option>
              ))}
            </select>
          </label>

          <h2>unitatea principală</h2>
          <label className="field">
            <span>nume</span>
            <input name="primary_unit_name" maxLength={200} />
          </label>
          <label className="field">
            <span>localitate</span>
            <input name="primary_locality" maxLength={200} />
          </label>
          <label className="field">
            <span>județ</span>
            <input name="primary_county" maxLength={200} />
          </label>
          <label className="field">
            <span>tip</span>
            <select name="unit_type" defaultValue="">
              <option value="">
                alege tipul
              </option>
              {UNIT_TYPES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>

          <h2>membri</h2>
          <p className="form-note">Între 2 și 6 elevi pentru jurizare. Nume, unitate, localitate și clasă (opțional acum).</p>
          {members.map((member, index) => (
            <div className="person" key={index}>
              <h3>membru {index + 1}</h3>
              <label className="field">
                <span>nume și prenume</span>
                <input
                  value={member.full_name}
                  onChange={(event) => patchMember(index, 'full_name', event.target.value)}
                />
              </label>
              <label className="field">
                <span>unitate</span>
                <input
                  value={member.unit_name}
                  onChange={(event) => patchMember(index, 'unit_name', event.target.value)}
                />
              </label>
              <label className="field">
                <span>localitate</span>
                <input
                  value={member.locality}
                  onChange={(event) => patchMember(index, 'locality', event.target.value)}
                />
              </label>
              <label className="field">
                <span>clasă</span>
                <input
                  value={member.school_class}
                  onChange={(event) => patchMember(index, 'school_class', event.target.value)}
                />
              </label>
              {members.length > 2 ? (
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => setMembers((rows) => rows.filter((_, i) => i !== index))}
                >
                  scoate membrul
                </button>
              ) : null}
            </div>
          ))}
          {members.length < 6 ? (
            <button type="button" className="text-btn" onClick={() => setMembers((rows) => [...rows, emptyMember()])}>
              adaugă membru
            </button>
          ) : null}

          <h2>coordonatori</h2>
          <p className="form-note">Unul sau doi profesori pentru jurizare (opțional acum).</p>
          {coordinators.map((coordinator, index) => (
            <div className="person" key={index}>
              <h3>coordonator {index + 1}</h3>
              <label className="field">
                <span>nume și prenume</span>
                <input
                  value={coordinator.full_name}
                  onChange={(event) => patchCoordinator(index, 'full_name', event.target.value)}
                />
              </label>
              <label className="field">
                <span>email</span>
                <input
                  type="email"
                  value={coordinator.email}
                  onChange={(event) => patchCoordinator(index, 'email', event.target.value)}
                />
              </label>
              <label className="field">
                <span>telefon</span>
                <input
                  value={coordinator.phone}
                  onChange={(event) => patchCoordinator(index, 'phone', event.target.value)}
                  placeholder="07xxxxxxxx"
                />
              </label>
              {coordinators.length > 1 ? (
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => setCoordinators((rows) => rows.filter((_, i) => i !== index))}
                >
                  scoate coordonatorul
                </button>
              ) : null}
            </div>
          ))}
          {coordinators.length < 2 ? (
            <button
              type="button"
              className="text-btn"
              onClick={() => setCoordinators((rows) => [...rows, emptyCoordinator()])}
            >
              adaugă coordonator
            </button>
          ) : null}

          <div className="agreements">
            <label className="check">
              <input type="checkbox" name="gdpr" />
              <span>Sunt de acord cu prelucrarea datelor pentru înscrierea în concurs.</span>
            </label>
            <label className="check">
              <input type="checkbox" name="partnership" />
              <span>Confirm că unitatea participă pe baza parteneriatului cu organizatorul.</span>
            </label>
          </div>

          {error ? <p className="form-error" role="alert">{error}</p> : null}
          <div className="turnstile-group">
            <div ref={signupCheck.containerRef} className="turnstile" />
            <div ref={loginCheck.containerRef} className="turnstile" />
            <div ref={registrationCheck.containerRef} className="turnstile" />
            <div ref={peopleCheck.containerRef} className="turnstile" />
            <div ref={submitCheck.containerRef} className="turnstile" />
          </div>
          <div className="actions">
            <button type="submit" className="text-btn" disabled={busy || !edition}>
              {busy ? 'se trimite…' : 'creează contul'}
            </button>
            <button type="button" className="text-btn" onClick={onBack}>
              înapoi
            </button>
          </div>
        </form>
      </section>
    </main>
  )
}
