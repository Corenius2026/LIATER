import { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '@/context/AuthContext';
import {
  fetchQuestionBankData,
  fetchBankTeachers,
  fetchClassUsageContext,
} from '@/services/questionBankService';
import {
  Library, Search, X, Check, CheckCircle2, AlertTriangle,
  Users, Lock, Folder, RefreshCw, Database
} from 'lucide-react';

const DIFFICULTY_LABELS = {
  basic: { label: 'Básica', bg: '#DCFCE7', color: '#166534' },
  intermediate: { label: 'Intermedia', bg: '#FEF3C7', color: '#92400E' },
  advanced: { label: 'Avanzada', bg: '#FEE2E2', color: '#991B1B' },
};

export default function QuestionBankPickerModal({
  isOpen,
  onClose,
  classId,
  existingBankQuestionIds = new Set(),
  onImportQuestions,
}) {
  const { currentUser } = useAuth();
  const isAdmin = currentUser?.role === 'admin';
  const userId = currentUser?.id;

  const [loading, setLoading] = useState(true);
  const [migrationMissing, setMigrationMissing] = useState(false);
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);

  const [folders, setFolders] = useState([]);
  const [items, setItems] = useState([]);
  const [ownersMap, setOwnersMap] = useState({});
  const [teachers, setTeachers] = useState([]);
  const [usageContext, setUsageContext] = useState({
    usedInThisClass: new Set(),
    usedInSameProgram: new Map(),
  });

  // Filtros
  const [scopeFilter, setScopeFilter] = useState('all'); // 'all' | 'personal' | 'shared'
  const [teacherFilter, setTeacherFilter] = useState('all');
  const [folderFilter, setFolderFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');

  // Selección
  const [selectedIds, setSelectedIds] = useState(new Set());

  useEffect(() => {
    if (!isOpen) return;
    let active = true;

    async function load() {
      setLoading(true);
      setError('');
      setSelectedIds(new Set());
      try {
        const [bankRes, usageRes, teacherList] = await Promise.all([
          fetchQuestionBankData(),
          fetchClassUsageContext(classId),
          isAdmin ? fetchBankTeachers() : Promise.resolve([]),
        ]);

        if (!active) return;

        if (bankRes.migrationMissing) {
          setMigrationMissing(true);
          return;
        }
        setMigrationMissing(false);
        if (bankRes.error) setError(bankRes.error);

        setFolders(bankRes.folders || []);
        setItems(bankRes.items || []);
        setOwnersMap(bankRes.ownersMap || {});
        setUsageContext(usageRes);
        setTeachers(teacherList);
      } catch (err) {
        if (active) setError(err.message || 'No se pudo cargar la biblioteca.');
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => { active = false; };
  }, [isOpen, classId, isAdmin]);

  const folderMap = useMemo(() => {
    const map = {};
    folders.forEach(f => { map[f.id] = f; });
    return map;
  }, [folders]);

  const availableFolders = useMemo(() => {
    return folders.filter(f => {
      if (scopeFilter === 'personal' && f.scope !== 'personal') return false;
      if (scopeFilter === 'shared' && f.scope !== 'shared') return false;
      if (isAdmin && teacherFilter !== 'all' && f.owner_id !== teacherFilter) return false;
      return true;
    });
  }, [folders, scopeFilter, teacherFilter, isAdmin]);

  const filteredItems = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return items.filter(item => {
      if (scopeFilter === 'personal') {
        if (item.scope !== 'personal') return false;
        if (!isAdmin && item.owner_id !== userId) return false;
      }
      if (scopeFilter === 'shared' && item.scope !== 'shared') return false;
      if (isAdmin && teacherFilter !== 'all' && item.owner_id !== teacherFilter) return false;
      if (folderFilter === 'none' && item.folder_id) return false;
      if (folderFilter !== 'all' && folderFilter !== 'none' && item.folder_id !== folderFilter) return false;
      if (typeFilter !== 'all' && item.question_type !== typeFilter) return false;

      if (term) {
        const textMatch = (item.text || '').toLowerCase().includes(term);
        const tagMatch = (item.tags || []).some(t => String(t).toLowerCase().includes(term));
        const folderMatch = (folderMap[item.folder_id]?.name || '').toLowerCase().includes(term);
        if (!textMatch && !tagMatch && !folderMatch) return false;
      }

      return true;
    });
  }, [items, scopeFilter, teacherFilter, folderFilter, typeFilter, searchTerm, isAdmin, userId, folderMap]);

  if (!isOpen) return null;

  const isAlreadyInClass = (bankId) => (
    existingBankQuestionIds.has(bankId) || usageContext.usedInThisClass.has(bankId)
  );

  const toggleSelect = (bankId) => {
    if (isAlreadyInClass(bankId)) return;
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(bankId)) next.delete(bankId);
      else next.add(bankId);
      return next;
    });
  };

  const handleConfirmImport = async () => {
    const selectedItems = items.filter(i => selectedIds.has(i.id));
    if (selectedItems.length === 0) return;
    setImporting(true);
    setError('');
    try {
      await onImportQuestions(selectedItems);
      onClose();
    } catch (err) {
      setError(err.message || 'No se pudieron importar las preguntas seleccionadas.');
    } finally {
      setImporting(false);
    }
  };

  const getOwnerLabel = (ownerId) => {
    if (!ownerId) return '';
    if (ownerId === userId) return 'Tú';
    const p = ownersMap[ownerId] || teachers.find(t => t.id === ownerId);
    return p?.full_name || p?.email || 'Docente';
  };

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.72)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 100000,
        padding: '1rem',
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#FFFFFF',
          borderRadius: '16px',
          width: '100%',
          maxWidth: '860px',
          maxHeight: '88vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 24px 54px rgba(0,0,0,0.32)',
        }}
      >
        {/* Header */}
        <div style={{
          padding: '1.15rem 1.45rem',
          borderBottom: '1px solid #E2E8F0',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: 'var(--navy)',
          color: '#FFFFFF',
          flexShrink: 0,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{
              width: '38px',
              height: '38px',
              borderRadius: '10px',
              background: 'rgba(252,163,17,0.18)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
              <Library size={20} color="var(--gold)" />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800 }}>
                Elegir Preguntas de la Biblioteca
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: '0.76rem', color: 'rgba(255,255,255,0.75)' }}>
                Se creará una copia independiente en esta clase para proteger el historial de notas.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar selector de biblioteca"
            style={{
              background: 'rgba(255,255,255,0.12)',
              color: '#FFFFFF',
              borderRadius: '50%',
              width: '32px',
              height: '32px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={17} />
          </button>
        </div>

        {/* Filtros */}
        {!migrationMissing && (
          <div style={{
            padding: '0.85rem 1.35rem',
            borderBottom: '1px solid #E2E8F0',
            background: '#F8FAFC',
            display: 'flex',
            gap: '0.6rem',
            flexWrap: 'wrap',
            alignItems: 'center',
            flexShrink: 0,
          }}>
            <div style={{ position: 'relative', flex: '1 1 200px' }}>
              <Search size={14} color="#64748B" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar pregunta, carpeta o etiqueta..."
                style={{ width: '100%', padding: '0.45rem 0.65rem 0.45rem 2rem', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.81rem', background: '#FFFFFF' }}
              />
            </div>

            <select
              value={scopeFilter}
              onChange={(e) => { setScopeFilter(e.target.value); setFolderFilter('all'); }}
              style={{ padding: '0.45rem 0.6rem', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.79rem', background: '#FFFFFF', fontWeight: 600 }}
            >
              <option value="all">Todo alcance</option>
              <option value="personal">{isAdmin ? 'Bancos personales' : 'Mi Biblioteca'}</option>
              <option value="shared">Mesas Compartidas</option>
            </select>

            {isAdmin && (
              <select
                value={teacherFilter}
                onChange={(e) => { setTeacherFilter(e.target.value); setFolderFilter('all'); }}
                style={{ padding: '0.45rem 0.6rem', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.79rem', background: '#FFFFFF', fontWeight: 600 }}
              >
                <option value="all">Todos los profesores</option>
                {teachers.map(t => (
                  <option key={t.id} value={t.id}>{t.full_name || t.email}</option>
                ))}
              </select>
            )}

            <select
              value={folderFilter}
              onChange={(e) => setFolderFilter(e.target.value)}
              style={{ padding: '0.45rem 0.6rem', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.79rem', background: '#FFFFFF', fontWeight: 600 }}
            >
              <option value="all">Todas las carpetas</option>
              <option value="none">Sin carpeta</option>
              {availableFolders.map(f => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </select>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              style={{ padding: '0.45rem 0.6rem', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.79rem', background: '#FFFFFF', fontWeight: 600 }}
            >
              <option value="all">Todos los tipos</option>
              <option value="single_choice">Opción múltiple</option>
              <option value="true_false">Verdadero / Falso</option>
            </select>
          </div>
        )}

        {/* Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '1.1rem 1.35rem', display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
          {error && (
            <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#991B1B', padding: '0.6rem 0.85rem', borderRadius: '8px', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <AlertTriangle size={15} /> <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div style={{ padding: '3rem', textAlign: 'center', color: '#64748B' }}>
              <RefreshCw size={24} className="spin" style={{ marginBottom: '0.5rem', color: 'var(--gold-dark)' }} />
              <div style={{ fontSize: '0.86rem', fontWeight: 600 }}>Cargando preguntas...</div>
            </div>
          ) : migrationMissing ? (
            <div style={{ padding: '2rem', background: '#FFFBEB', border: '1.5px dashed #FCD34D', borderRadius: '12px', textAlign: 'center', color: '#78350F' }}>
              <Database size={30} color="#B45309" style={{ marginBottom: '0.6rem' }} />
              <div style={{ fontWeight: 800, fontSize: '0.96rem', marginBottom: '0.3rem' }}>
                Migración SQL pendiente en Supabase Cloud
              </div>
              <p style={{ margin: 0, fontSize: '0.82rem' }}>
                Ejecuta <code>supabase/migrations/20261229010000_create_question_bank_system.sql</code> en el SQL Editor para habilitar la Biblioteca de Preguntas.
              </p>
            </div>
          ) : filteredItems.length === 0 ? (
            <div style={{ padding: '2.5rem', textAlign: 'center', color: '#64748B', border: '1px dashed #CBD5E1', borderRadius: '12px' }}>
              <Library size={28} style={{ marginBottom: '0.5rem', opacity: 0.6 }} />
              <div style={{ fontWeight: 700, color: 'var(--navy)', marginBottom: '0.2rem' }}>No se encontraron preguntas</div>
              <div style={{ fontSize: '0.82rem' }}>
                Crea preguntas desde el menú <strong>Biblioteca de Preguntas</strong> o ajusta los filtros.
              </div>
            </div>
          ) : (
            filteredItems.map(item => {
              const disabled = isAlreadyInClass(item.id);
              const checked = selectedIds.has(item.id);
              const usedClasses = usageContext.usedInSameProgram.get(item.id) || [];
              const diff = DIFFICULTY_LABELS[item.difficulty] || DIFFICULTY_LABELS.intermediate;
              const folder = item.folder_id ? folderMap[item.folder_id] : null;
              const opts = Array.isArray(item.options) ? item.options : [];

              return (
                <div
                  key={item.id}
                  onClick={() => toggleSelect(item.id)}
                  style={{
                    padding: '0.85rem 1rem',
                    borderRadius: '10px',
                    border: checked
                      ? '1.5px solid var(--navy)'
                      : disabled
                      ? '1px solid #BBF7D0'
                      : '1px solid #E2E8F0',
                    background: checked
                      ? 'rgba(20, 33, 61, 0.04)'
                      : disabled
                      ? '#F0FDF4'
                      : '#FFFFFF',
                    cursor: disabled ? 'not-allowed' : 'pointer',
                    opacity: disabled ? 0.78 : 1,
                    display: 'flex',
                    gap: '0.8rem',
                    alignItems: 'flex-start',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {/* Checkbox visual */}
                  <div style={{
                    width: '20px',
                    height: '20px',
                    borderRadius: '5px',
                    flexShrink: 0,
                    marginTop: '2px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    border: checked || disabled ? 'none' : '2px solid #CBD5E1',
                    background: disabled ? '#16A34A' : checked ? 'var(--navy)' : '#FFFFFF',
                    color: '#FFFFFF',
                  }}>
                    {(checked || disabled) && <Check size={13} strokeWidth={3} />}
                  </div>

                  <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
                      <span style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3px',
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        padding: '1px 7px',
                        borderRadius: '999px',
                        background: item.scope === 'shared' ? '#E0F2FE' : '#F1F5F9',
                        color: item.scope === 'shared' ? '#0369A1' : '#334155',
                      }}>
                        {item.scope === 'shared' ? <Users size={10} /> : <Lock size={10} />}
                        {item.scope === 'shared' ? 'Compartida' : 'Personal'}
                      </span>

                      <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '1px 7px', borderRadius: '999px', background: diff.bg, color: diff.color }}>
                        {diff.label}
                      </span>

                      <span style={{ fontSize: '0.68rem', fontWeight: 600, color: '#64748B' }}>
                        {item.question_type === 'true_false' ? 'V/F' : 'Opción múltiple'}
                      </span>

                      {folder && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '0.68rem', color: '#475569' }}>
                          <Folder size={10} /> {folder.name}
                        </span>
                      )}

                      {(isAdmin || item.scope === 'shared') && (
                        <span style={{ fontSize: '0.68rem', color: '#64748B' }}>
                          · {getOwnerLabel(item.owner_id)}
                        </span>
                      )}

                      {disabled && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '0.68rem', fontWeight: 700, color: '#15803D', background: '#DCFCE7', padding: '1px 7px', borderRadius: '999px' }}>
                          <CheckCircle2 size={11} /> Ya en esta clase
                        </span>
                      )}

                      {!disabled && usedClasses.length > 0 && (
                        <span
                          title={`Usada en: ${usedClasses.join(', ')}`}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '0.68rem', fontWeight: 700, color: '#92400E', background: '#FEF3C7', padding: '1px 7px', borderRadius: '999px' }}
                        >
                          <AlertTriangle size={11} /> Usada en otra clase de este programa
                        </span>
                      )}
                    </div>

                    <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--navy)', lineHeight: 1.4 }}>
                      {item.text}
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', fontSize: '0.76rem', color: '#475569' }}>
                      {opts.slice(0, 4).map((o, idx) => (
                        <span
                          key={idx}
                          style={{
                            padding: '2px 7px',
                            borderRadius: '6px',
                            background: o.is_correct ? '#DCFCE7' : '#F1F5F9',
                            color: o.is_correct ? '#166534' : '#475569',
                            fontWeight: o.is_correct ? 700 : 500,
                          }}
                        >
                          {o.text}
                        </span>
                      ))}
                      {opts.length > 4 && <span>+{opts.length - 4} más</span>}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div style={{
          padding: '0.95rem 1.35rem',
          borderTop: '1px solid #E2E8F0',
          background: '#F8FAFC',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
          flexWrap: 'wrap',
          flexShrink: 0,
        }}>
          <div style={{ fontSize: '0.82rem', color: '#475569', fontWeight: 600 }}>
            {selectedIds.size === 0
              ? 'Selecciona una o más preguntas para agregar'
              : `${selectedIds.size} ${selectedIds.size === 1 ? 'pregunta seleccionada' : 'preguntas seleccionadas'}`}
          </div>

          <div style={{ display: 'flex', gap: '0.6rem' }}>
            <button type="button" onClick={onClose} className="btn btn-outline" style={{ background: '#FFFFFF' }}>
              Cancelar
            </button>
            <button
              type="button"
              disabled={selectedIds.size === 0 || importing}
              onClick={handleConfirmImport}
              className="btn btn-primary"
              style={{ fontWeight: 700 }}
            >
              {importing
                ? 'Agregando...'
                : `Agregar ${selectedIds.size > 0 ? selectedIds.size : ''} ${selectedIds.size === 1 ? 'pregunta' : 'preguntas'} a esta clase`}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
