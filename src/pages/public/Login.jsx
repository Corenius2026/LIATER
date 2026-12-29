import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import liaterLogo from '@/assets/liater-logo.png';
import unalPillLogo from '@/assets/unal-pill-logo.png';
import coreniusLogoWhite from '@/assets/Corenius_Logo_Blanco.svg';

const DEV_ROLE_OPTIONS = [
  { id: 'student', label: 'Estudiante' },
  { id: 'teacher', label: 'Profesor' },
  { id: 'admin', label: 'Admin' },
];

function DevQuickLoginPanel({ onAuthenticated }) {
  const { loginWithSession } = useAuth();
  const [configured, setConfigured] = useState({ student: false, teacher: false, admin: false });
  const [busyRole, setBusyRole] = useState(null);
  const [showConfig, setShowConfig] = useState(false);
  const [selectedRole, setSelectedRole] = useState('student');
  const [devEmail, setDevEmail] = useState('');
  const [devPassword, setDevPassword] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);
  const [devMsg, setDevMsg] = useState({ type: '', text: '' });

  const loadConfiguredStatus = async () => {
    try {
      const res = await fetch('/__dev/test-accounts');
      const data = await res.json();
      if (res.ok && data?.ok && data.configured) {
        setConfigured(data.configured);
      }
    } catch {
      // Silenciar si el endpoint local no está disponible
    }
  };

  useEffect(() => {
    loadConfiguredStatus();
  }, []);

  const handleQuickLogin = async (roleId) => {
    setDevMsg({ type: '', text: '' });

    if (!configured[roleId]) {
      setSelectedRole(roleId);
      setShowConfig(true);
      setDevMsg({
        type: 'info',
        text: `Ingresa las credenciales locales para ${DEV_ROLE_OPTIONS.find(r => r.id === roleId)?.label}.`,
      });
      return;
    }

    setBusyRole(roleId);
    try {
      const res = await fetch('/__dev/test-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: roleId }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data?.ok || !data?.access_token || !data?.refresh_token) {
        setDevMsg({ type: 'error', text: data?.error || 'No se pudo iniciar sesión en este perfil.' });
        return;
      }

      const result = await loginWithSession(data.access_token, data.refresh_token);
      if (result.success) {
        onAuthenticated();
      } else {
        setDevMsg({ type: 'error', text: result.message || 'Error al establecer la sesión.' });
      }
    } catch {
      setDevMsg({ type: 'error', text: 'Error de conexión con el servidor local.' });
    } finally {
      setBusyRole(null);
    }
  };

  const handleSaveDevCredentials = async (e) => {
    e.preventDefault();
    setDevMsg({ type: '', text: '' });
    if (!devEmail.trim() || !devPassword) {
      setDevMsg({ type: 'error', text: 'Completa correo y contraseña antes de guardar.' });
      return;
    }

    setSavingConfig(true);
    try {
      const res = await fetch('/__dev/test-accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: selectedRole,
          email: devEmail.trim(),
          password: devPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data?.ok) {
        setDevMsg({ type: 'error', text: data?.error || 'No se pudieron guardar las credenciales.' });
        return;
      }

      if (data.configured) setConfigured(data.configured);
      setDevEmail('');
      setDevPassword('');
      const roleLabel = DEV_ROLE_OPTIONS.find(r => r.id === selectedRole)?.label || selectedRole;
      setDevMsg({ type: 'success', text: `Credenciales locales guardadas para ${roleLabel}.` });
    } catch {
      setDevMsg({ type: 'error', text: 'No se pudo comunicar con el servidor local.' });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleClearRole = async () => {
    setDevMsg({ type: '', text: '' });
    setSavingConfig(true);
    try {
      const res = await fetch('/__dev/test-accounts', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: selectedRole }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok && data.configured) {
        setConfigured(data.configured);
        const roleLabel = DEV_ROLE_OPTIONS.find(r => r.id === selectedRole)?.label || selectedRole;
        setDevMsg({ type: 'info', text: `Se limpiaron las credenciales locales de ${roleLabel}.` });
      }
    } catch {
      setDevMsg({ type: 'error', text: 'Error al limpiar credenciales locales.' });
    } finally {
      setSavingConfig(false);
    }
  };

  return (
    <div style={{
      marginTop: '0.95rem',
      paddingTop: '0.85rem',
      borderTop: '1px dashed #e2e8f0',
    }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: '0.5rem',
      }}>
        <span style={{
          fontSize: '0.68rem',
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
          color: '#64748b',
        }}>
          Entorno Local (Solo DEV)
        </span>
        <button
          type="button"
          onClick={() => {
            setShowConfig((prev) => !prev);
            setDevMsg({ type: '', text: '' });
          }}
          style={{
            background: 'none',
            border: 'none',
            padding: 0,
            color: '#14213D',
            fontSize: '0.68rem',
            fontWeight: 600,
            cursor: 'pointer',
            textDecoration: 'underline',
          }}
        >
          {showConfig ? 'Ocultar configuración' : 'Configurar credenciales locales'}
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.45rem' }}>
        {DEV_ROLE_OPTIONS.map((role) => {
          const isReady = configured[role.id];
          const isLoadingRole = busyRole === role.id;
          return (
            <button
              key={role.id}
              type="button"
              disabled={Boolean(busyRole)}
              onClick={() => handleQuickLogin(role.id)}
              title={isReady ? `Entrar como ${role.label}` : `Configurar credenciales de ${role.label}`}
              style={{
                padding: '0.42rem 0.35rem',
                borderRadius: '0.45rem',
                border: isReady ? '1px solid #14213D' : '1px dashed #cbd5e1',
                background: isReady ? '#14213D' : '#f8fafc',
                color: isReady ? '#FFFFFF' : '#64748b',
                fontSize: '0.73rem',
                fontWeight: 700,
                cursor: busyRole ? 'not-allowed' : 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '1px',
                opacity: busyRole && !isLoadingRole ? 0.6 : 1,
                transition: 'all 0.15s ease',
              }}
            >
              <span>{isLoadingRole ? '...' : role.label}</span>
              <span style={{
                fontSize: '0.58rem',
                fontWeight: 500,
                color: isReady ? 'rgba(252,163,17,0.95)' : '#94a3b8',
              }}>
                {isReady ? 'Listo' : 'Sin configurar'}
              </span>
            </button>
          );
        })}
      </div>

      {devMsg.text && (
        <div style={{
          marginTop: '0.5rem',
          padding: '0.4rem 0.6rem',
          borderRadius: '0.4rem',
          fontSize: '0.71rem',
          fontWeight: 500,
          background: devMsg.type === 'error' ? '#fef2f2' : devMsg.type === 'success' ? '#f0fdf4' : '#f8fafc',
          color: devMsg.type === 'error' ? '#dc2626' : devMsg.type === 'success' ? '#15803d' : '#475569',
          border: `1px solid ${devMsg.type === 'error' ? '#fecaca' : devMsg.type === 'success' ? '#bbf7d0' : '#e2e8f0'}`,
        }}>
          {devMsg.text}
        </div>
      )}

      {showConfig && (
        <form
          onSubmit={handleSaveDevCredentials}
          autoComplete="off"
          style={{
            marginTop: '0.6rem',
            padding: '0.65rem',
            borderRadius: '0.5rem',
            background: '#f8fafc',
            border: '1px solid #e2e8f0',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.45rem',
          }}
        >
          <select
            value={selectedRole}
            onChange={(e) => setSelectedRole(e.target.value)}
            aria-label="Seleccionar rol local"
            style={{
              width: '100%',
              padding: '0.4rem 0.55rem',
              borderRadius: '0.4rem',
              border: '1px solid #cbd5e1',
              fontSize: '0.76rem',
              background: '#fff',
              color: '#14213D',
              fontWeight: 600,
            }}
          >
            {DEV_ROLE_OPTIONS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label} {configured[r.id] ? '(configurado)' : '(pendiente)'}
              </option>
            ))}
          </select>

          <input
            type="email"
            placeholder="Correo de prueba"
            value={devEmail}
            onChange={(e) => setDevEmail(e.target.value)}
            autoComplete="off"
            style={{
              width: '100%',
              padding: '0.42rem 0.6rem',
              borderRadius: '0.4rem',
              border: '1px solid #cbd5e1',
              fontSize: '0.76rem',
              background: '#fff',
              color: '#000',
            }}
          />

          <input
            type="password"
            placeholder="Contraseña de prueba"
            value={devPassword}
            onChange={(e) => setDevPassword(e.target.value)}
            autoComplete="new-password"
            style={{
              width: '100%',
              padding: '0.42rem 0.6rem',
              borderRadius: '0.4rem',
              border: '1px solid #cbd5e1',
              fontSize: '0.76rem',
              background: '#fff',
              color: '#000',
            }}
          />

          <div style={{ display: 'flex', gap: '0.4rem' }}>
            <button
              type="submit"
              disabled={savingConfig}
              style={{
                flex: 1,
                padding: '0.42rem 0.6rem',
                borderRadius: '0.4rem',
                border: 'none',
                background: '#14213D',
                color: '#FFFFFF',
                fontSize: '0.72rem',
                fontWeight: 700,
                cursor: savingConfig ? 'not-allowed' : 'pointer',
              }}
            >
              {savingConfig ? 'Guardando...' : 'Guardar en local (.env.test.local)'}
            </button>
            {configured[selectedRole] && (
              <button
                type="button"
                disabled={savingConfig}
                onClick={handleClearRole}
                title="Borrar credenciales guardadas para este rol"
                style={{
                  padding: '0.42rem 0.55rem',
                  borderRadius: '0.4rem',
                  border: '1px solid #fca5a5',
                  background: '#fef2f2',
                  color: '#dc2626',
                  fontSize: '0.7rem',
                  fontWeight: 700,
                  cursor: savingConfig ? 'not-allowed' : 'pointer',
                }}
              >
                Limpiar
              </button>
            )}
          </div>

          <p style={{ margin: 0, fontSize: '0.62rem', color: '#64748b', lineHeight: 1.35 }}>
            Se guarda solo en <code>.env.test.local</code> (ignorado por Git y excluido de producción).
          </p>
        </form>
      )}
    </div>
  );
}

export default function Login() {
  const navigate = useNavigate();
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    const result = await login(email, password);
    setLoading(false);
    if (result.success) {
      navigate('/portal');
    } else {
      setError(result.message);
    }
  };

  return (
    <div style={{
      minHeight: '100vh',
      width: '100%',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '1rem',
      boxSizing: 'border-box',
      background: 'linear-gradient(135deg, #14213D 0%, #000000 100%)',
    }}>
      {/* Card Blanca Independiente de Login */}
      <div style={{
        width: '100%',
        maxWidth: '400px',
        background: 'rgba(255, 255, 255, 0.98)',
        borderRadius: '1.25rem',
        boxShadow: '0 24px 64px rgba(0, 0, 0, 0.40)',
        padding: '1.35rem 2rem 1.15rem',
        position: 'relative',
        zIndex: 1,
        animation: 'fadeSlideUp 0.45s cubic-bezier(0.4, 0, 0.2, 1) both',
        border: '1px solid rgba(252, 163, 17, 0.15)',
        display: 'flex',
        flexDirection: 'column',
      }}>

        {/* Logo LIATER */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: '0.85rem' }}>
          <img
            src={liaterLogo}
            alt="LIATER"
            style={{
              height: '95px',
              objectFit: 'contain',
            }}
          />
          <p style={{ color: '#6b7280', fontSize: '0.78rem', fontWeight: 600, marginTop: '0.2rem' }}>
            Portal Educativo
          </p>
        </div>

        {/* Línea dorada decorativa */}
        <div style={{ height: '2px', background: 'linear-gradient(90deg, transparent, #FCA311, transparent)', marginBottom: '1.15rem', borderRadius: '9999px' }} />

        {error && (
          <div style={{
            backgroundColor: '#fef2f2', color: '#dc2626',
            padding: '0.55rem 0.85rem', borderRadius: '0.5rem',
            marginBottom: '0.85rem', fontSize: '0.82rem',
            textAlign: 'center', border: '1px solid #fca5a5', fontWeight: 500,
          }}>
            {error}
          </div>
        )}

        <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div>
            <label style={{ display: 'block', marginBottom: '0.25rem', fontWeight: 600, fontSize: '0.82rem', color: '#14213D' }}>
              Correo Electrónico
            </label>
            <input
              type="email"
              placeholder="usuario@unal.edu.co"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={loading}
              style={{
                width: '100%', padding: '0.62rem 0.85rem',
                borderRadius: '0.5rem', border: '1.5px solid #e0e0e0',
                fontSize: '0.88rem', background: '#fafafa', color: '#000',
              }}
            />
          </div>

          <div>
            <label style={{ display: 'block', marginBottom: '0.25rem', fontWeight: 600, fontSize: '0.82rem', color: '#14213D' }}>
              Contraseña
            </label>
            <input
              type="password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              disabled={loading}
              style={{
                width: '100%', padding: '0.62rem 0.85rem',
                borderRadius: '0.5rem', border: '1.5px solid #e0e0e0',
                fontSize: '0.88rem', background: '#fafafa', color: '#000',
              }}
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            style={{
              marginTop: '0.25rem', width: '100%', padding: '0.72rem',
              borderRadius: '0.5rem',
              background: loading ? '#e0e0e0' : '#FCA311',
              color: loading ? '#9ca3af' : '#000',
              fontWeight: 800, fontSize: '0.9rem',
              border: 'none', cursor: loading ? 'not-allowed' : 'pointer',
              transition: 'all 0.25s ease',
              boxShadow: loading ? 'none' : '0 4px 18px rgba(252,163,17,0.40)',
              letterSpacing: '0.04em',
            }}
            onMouseOver={(e) => { if (!loading) { e.currentTarget.style.background = '#d98a00'; e.currentTarget.style.transform = 'translateY(-1px)'; } }}
            onMouseOut={(e) => { e.currentTarget.style.background = loading ? '#e0e0e0' : '#FCA311'; e.currentTarget.style.transform = 'translateY(0)'; }}
          >
            {loading ? 'Verificando...' : 'Iniciar Sesión →'}
          </button>
        </form>

        <div style={{ textAlign: 'center', marginTop: '0.9rem' }}>
          <Link to="/"
            style={{ color: '#9ca3af', fontSize: '0.78rem', fontWeight: 500, transition: 'color 0.2s' }}
            onMouseOver={(e) => e.currentTarget.style.color = '#FCA311'}
            onMouseOut={(e) => e.currentTarget.style.color = '#9ca3af'}
          >
            ← Volver al Inicio
          </Link>
        </div>

        {import.meta.env.DEV && (
          <DevQuickLoginPanel onAuthenticated={() => navigate('/portal')} />
        )}
      </div>

      {/* Institucional UNAL Independiente Fuera de la Tarjeta */}
      <div style={{
        marginTop: '0.85rem',
        zIndex: 1,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '0.25rem',
        animation: 'fadeIn 0.5s ease both',
      }}>
        <img
          src={unalPillLogo}
          alt="UNAL - Universidad Nacional de Colombia"
          style={{
            height: '92px',
            maxWidth: '310px',
            objectFit: 'contain',
            filter: 'drop-shadow(0 4px 18px rgba(0,0,0,0.5))',
          }}
        />
        <span style={{ color: 'rgba(255, 255, 255, 0.70)', fontSize: '0.78rem', fontWeight: 600, letterSpacing: '0.05em' }}>
          UNIVERSIDAD NACIONAL DE COLOMBIA
        </span>
        <span style={{ color: 'rgba(255, 255, 255, 0.40)', fontSize: '0.68rem', fontWeight: 400 }}>
          © {new Date().getFullYear()} Laboratorio LIATER
        </span>
      </div>

      {/* Firma de Corenius discreta y elegante en la esquina inferior derecha con enlace */}
      <a 
        href="https://www.corenius.com/"
        target="_blank"
        rel="noopener noreferrer"
        title="Corenius | Transformación Digital"
        style={{
          position: 'absolute',
          bottom: '1.25rem',
          right: '1.75rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.45rem',
          zIndex: 10,
          opacity: 0.75,
          textDecoration: 'none',
          cursor: 'pointer',
          transition: 'all 0.2s ease'
        }}
        onMouseOver={(e) => { e.currentTarget.style.opacity = '1'; e.currentTarget.style.transform = 'translateY(-1px)'; }}
        onMouseOut={(e) => { e.currentTarget.style.opacity = '0.75'; e.currentTarget.style.transform = 'translateY(0)'; }}
      >
        <span style={{ color: 'rgba(255, 255, 255, 0.45)', fontSize: '0.68rem', fontWeight: 500 }}>
          Desarrollo por
        </span>
        <img
          src={coreniusLogoWhite}
          alt="Corenius - Transformación Digital"
          style={{ height: '18px', objectFit: 'contain' }}
        />
      </a>
    </div>
  );
}
