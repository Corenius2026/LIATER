import { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '@/context/AuthContext';
import ConfirmModal from '@/components/common/ConfirmModal';
import {
  fetchQuestionBankData,
  fetchBankTeachers,
  createBankFolder,
  updateBankFolder,
  deleteBankFolder,
  createBankQuestion,
  updateBankQuestion,
  deleteBankQuestion,
  duplicateOrAssignQuestion,
} from '@/services/questionBankService';
import {
  Library, Folder, FolderPlus, Plus, Search, Pencil, Trash2, Copy,
  Users, Lock, Check, CheckCircle2, AlertTriangle, X, RefreshCw,
  Tag, ArrowRightLeft, Layers, Database, FileQuestion
} from 'lucide-react';

const DIFFICULTY_META = {
  basic: { label: 'Básica', bg: '#DCFCE7', color: '#166534', border: '#86EFAC' },
  intermediate: { label: 'Intermedia', bg: '#FEF3C7', color: '#92400E', border: '#FDE68A' },
  advanced: { label: 'Avanzada', bg: '#FEE2E2', color: '#991B1B', border: '#FCA5A5' },
};

const EMPTY_OPTIONS = () => [
  { text: '', is_correct: true },
  { text: '', is_correct: false },
  { text: '', is_correct: false },
  { text: '', is_correct: false },
];

const TRUE_FALSE_OPTIONS = (trueCorrect = true) => [
  { text: 'Verdadero', is_correct: trueCorrect },
  { text: 'Falso', is_correct: !trueCorrect },
];

export default function QuestionBank() {
  const { currentUser } = useAuth();
  const role = currentUser?.role || 'teacher';
  const isAdmin = role === 'admin';
  const userId = currentUser?.id;

  const [loading, setLoading] = useState(true);
  const [migrationMissing, setMigrationMissing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [toast, setToast] = useState(null);

  const [folders, setFolders] = useState([]);
  const [items, setItems] = useState([]);
  const [ownersMap, setOwnersMap] = useState({});
  const [usageCountMap, setUsageCountMap] = useState({});
  const [teachers, setTeachers] = useState([]);

  // Filtros
  const [scopeFilter, setScopeFilter] = useState('all'); // 'all' | 'personal' | 'shared' | 'by_teacher'
  const [selectedTeacherId, setSelectedTeacherId] = useState('all');
  const [selectedFolderId, setSelectedFolderId] = useState('all'); // 'all' | 'none' | uuid
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [difficultyFilter, setDifficultyFilter] = useState('all');

  // Modal Carpeta
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState(null);
  const [folderForm, setFolderForm] = useState({
    name: '',
    description: '',
    scope: 'personal',
    ownerId: '',
  });
  const [savingFolder, setSavingFolder] = useState(false);
  const [folderError, setFolderError] = useState('');

  // Modal Pregunta (1 a 1)
  const [questionModalOpen, setQuestionModalOpen] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState(null);
  const [questionForm, setQuestionForm] = useState({
    scope: 'personal',
    ownerId: '',
    folderId: '',
    questionType: 'single_choice',
    text: '',
    options: EMPTY_OPTIONS(),
    explanation: '',
    difficulty: 'intermediate',
    tagsInput: '',
  });
  const [savingQuestion, setSavingQuestion] = useState(false);
  const [questionError, setQuestionError] = useState('');

  // Modal Copiar / Asignar Pregunta
  const [assignModalItem, setAssignModalItem] = useState(null);
  const [assignForm, setAssignForm] = useState({
    mode: 'copy', // 'copy' | 'move'
    targetScope: 'personal',
    targetOwnerId: '',
    targetFolderId: '',
  });
  const [savingAssign, setSavingAssign] = useState(false);
  const [assignError, setAssignError] = useState('');

  // Confirmación eliminar
  const [deleteTarget, setDeleteTarget] = useState(null); // { type: 'folder' | 'question', data }
  const [deleting, setDeleting] = useState(false);

  const showToast = (text, type = 'success') => {
    setToast({ text, type });
    setTimeout(() => setToast(null), 4000);
  };

  const loadBank = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [bankRes, teacherList] = await Promise.all([
        fetchQuestionBankData(),
        isAdmin ? fetchBankTeachers() : Promise.resolve([]),
      ]);

      if (bankRes.migrationMissing) {
        setMigrationMissing(true);
        setFolders([]);
        setItems([]);
        setTeachers(teacherList);
        return;
      }

      setMigrationMissing(false);
      if (bankRes.error) {
        setLoadError(bankRes.error);
      }
      setFolders(bankRes.folders || []);
      setItems(bankRes.items || []);
      setOwnersMap(bankRes.ownersMap || {});
      setUsageCountMap(bankRes.usageCountMap || {});
      setTeachers(teacherList);
    } catch (err) {
      setLoadError(err.message || 'No se pudo cargar la biblioteca de preguntas.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (userId) {
      loadBank();
    }
  }, [userId, isAdmin]);

  const getOwnerLabel = (ownerId) => {
    if (!ownerId) return 'Sin asignar';
    if (ownerId === userId) return isAdmin ? 'Administrador (Tú)' : 'Tú';
    const profile = ownersMap[ownerId] || teachers.find(t => t.id === ownerId);
    return profile?.full_name || profile?.email || 'Docente';
  };

  const canManageFolder = (folder) => isAdmin || folder.owner_id === userId;
  const canManageItem = (item) => isAdmin || item.owner_id === userId;

  // Carpetas visibles según alcance/profesor seleccionado
  const visibleFolders = useMemo(() => {
    return folders.filter(f => {
      if (scopeFilter === 'personal' && f.scope !== 'personal') return false;
      if (scopeFilter === 'shared' && f.scope !== 'shared') return false;
      if (isAdmin && scopeFilter === 'by_teacher' && selectedTeacherId !== 'all') {
        if (f.owner_id !== selectedTeacherId) return false;
      }
      if (!isAdmin && scopeFilter === 'personal' && f.owner_id !== userId) return false;
      return true;
    });
  }, [folders, scopeFilter, selectedTeacherId, isAdmin, userId]);

  const personalFolders = visibleFolders.filter(f => f.scope === 'personal');
  const sharedFolders = visibleFolders.filter(f => f.scope === 'shared');

  const folderNameMap = useMemo(() => {
    const map = {};
    folders.forEach(f => {
      map[f.id] = f;
    });
    return map;
  }, [folders]);

  const folderItemCounts = useMemo(() => {
    const counts = { all: 0, none: 0 };
    items.forEach(item => {
      if (scopeFilter === 'personal' && (item.scope !== 'personal' || (!isAdmin && item.owner_id !== userId))) return;
      if (scopeFilter === 'shared' && item.scope !== 'shared') return;
      if (isAdmin && scopeFilter === 'by_teacher' && selectedTeacherId !== 'all' && item.owner_id !== selectedTeacherId) return;

      counts.all += 1;
      if (!item.folder_id) {
        counts.none += 1;
      } else {
        counts[item.folder_id] = (counts[item.folder_id] || 0) + 1;
      }
    });
    return counts;
  }, [items, scopeFilter, selectedTeacherId, isAdmin, userId]);

  const filteredItems = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return items.filter(item => {
      if (scopeFilter === 'personal') {
        if (item.scope !== 'personal') return false;
        if (!isAdmin && item.owner_id !== userId) return false;
      }
      if (scopeFilter === 'shared' && item.scope !== 'shared') return false;
      if (isAdmin && scopeFilter === 'by_teacher' && selectedTeacherId !== 'all') {
        if (item.owner_id !== selectedTeacherId) return false;
      }

      if (selectedFolderId === 'none' && item.folder_id) return false;
      if (selectedFolderId !== 'all' && selectedFolderId !== 'none' && item.folder_id !== selectedFolderId) return false;

      if (typeFilter !== 'all' && item.question_type !== typeFilter) return false;
      if (difficultyFilter !== 'all' && item.difficulty !== difficultyFilter) return false;

      if (term) {
        const textMatch = (item.text || '').toLowerCase().includes(term);
        const expMatch = (item.explanation || '').toLowerCase().includes(term);
        const tagsMatch = (item.tags || []).some(t => String(t).toLowerCase().includes(term));
        const folderMatch = (folderNameMap[item.folder_id]?.name || '').toLowerCase().includes(term);
        if (!textMatch && !expMatch && !tagsMatch && !folderMatch) return false;
      }

      return true;
    });
  }, [items, scopeFilter, selectedTeacherId, selectedFolderId, typeFilter, difficultyFilter, searchTerm, isAdmin, userId, folderNameMap]);

  // KPIs globales
  const kpis = useMemo(() => {
    const total = items.length;
    const personal = items.filter(i => i.scope === 'personal' && (isAdmin || i.owner_id === userId)).length;
    const shared = items.filter(i => i.scope === 'shared').length;
    const used = items.filter(i => (usageCountMap[i.id] || 0) > 0).length;
    return { total, personal, shared, used };
  }, [items, usageCountMap, isAdmin, userId]);

  // ── HANDLERS DE CARPETAS ──
  const openCreateFolder = (defaultScope = 'personal') => {
    setEditingFolder(null);
    setFolderError('');
    setFolderForm({
      name: '',
      description: '',
      scope: defaultScope,
      ownerId: isAdmin && selectedTeacherId !== 'all' && scopeFilter === 'by_teacher'
        ? selectedTeacherId
        : userId,
    });
    setFolderModalOpen(true);
  };

  const openEditFolder = (folder) => {
    setEditingFolder(folder);
    setFolderError('');
    setFolderForm({
      name: folder.name || '',
      description: folder.description || '',
      scope: folder.scope || 'personal',
      ownerId: folder.owner_id || userId,
    });
    setFolderModalOpen(true);
  };

  const handleSaveFolder = async (e) => {
    e.preventDefault();
    setFolderError('');
    if (!folderForm.name.trim()) {
      setFolderError('El nombre de la carpeta es obligatorio.');
      return;
    }

    setSavingFolder(true);
    try {
      const targetOwnerId = isAdmin
        ? (folderForm.ownerId || userId)
        : userId;

      if (editingFolder) {
        await updateBankFolder(editingFolder.id, {
          name: folderForm.name,
          description: folderForm.description,
          scope: folderForm.scope,
          ownerId: targetOwnerId,
        });
        showToast('Carpeta actualizada correctamente.');
      } else {
        await createBankFolder({
          name: folderForm.name,
          description: folderForm.description,
          scope: folderForm.scope,
          ownerId: targetOwnerId,
          createdBy: userId,
        });
        showToast(folderForm.scope === 'shared' ? 'Mesa compartida creada.' : 'Carpeta creada correctamente.');
      }
      setFolderModalOpen(false);
      await loadBank();
    } catch (err) {
      setFolderError(err.message || 'No se pudo guardar la carpeta.');
    } finally {
      setSavingFolder(false);
    }
  };

  // ── HANDLERS DE PREGUNTAS ──
  const openCreateQuestion = () => {
    const activeFolder = selectedFolderId !== 'all' && selectedFolderId !== 'none'
      ? folderNameMap[selectedFolderId]
      : null;

    const initialScope = activeFolder
      ? activeFolder.scope
      : (scopeFilter === 'shared' ? 'shared' : 'personal');

    const initialOwner = activeFolder
      ? (isAdmin ? activeFolder.owner_id : userId)
      : (isAdmin && scopeFilter === 'by_teacher' && selectedTeacherId !== 'all' ? selectedTeacherId : userId);

    const initialFolderId = activeFolder && canManageFolder(activeFolder)
      ? activeFolder.id
      : '';

    setEditingQuestion(null);
    setQuestionError('');
    setQuestionForm({
      scope: initialScope,
      ownerId: initialOwner,
      folderId: initialFolderId,
      questionType: 'single_choice',
      text: '',
      options: EMPTY_OPTIONS(),
      explanation: '',
      difficulty: 'intermediate',
      tagsInput: '',
    });
    setQuestionModalOpen(true);
  };

  const openEditQuestion = (item) => {
    const rawOpts = Array.isArray(item.options) && item.options.length > 0
      ? item.options.map(o => ({ text: o.text || '', is_correct: Boolean(o.is_correct) }))
      : (item.question_type === 'true_false' ? TRUE_FALSE_OPTIONS(true) : EMPTY_OPTIONS());

    setEditingQuestion(item);
    setQuestionError('');
    setQuestionForm({
      scope: item.scope || 'personal',
      ownerId: item.owner_id || userId,
      folderId: item.folder_id || '',
      questionType: item.question_type || 'single_choice',
      text: item.text || '',
      options: rawOpts,
      explanation: item.explanation || '',
      difficulty: item.difficulty || 'intermediate',
      tagsInput: Array.isArray(item.tags) ? item.tags.join(', ') : '',
    });
    setQuestionModalOpen(true);
  };

  const handleQuestionTypeChange = (nextType) => {
    setQuestionForm(prev => {
      if (nextType === prev.questionType) return prev;
      if (nextType === 'true_false') {
        return { ...prev, questionType: nextType, options: TRUE_FALSE_OPTIONS(true) };
      }
      return { ...prev, questionType: nextType, options: EMPTY_OPTIONS() };
    });
  };

  const handleOptionChange = (idx, text) => {
    setQuestionForm(prev => ({
      ...prev,
      options: prev.options.map((o, i) => (i === idx ? { ...o, text } : o)),
    }));
  };

  const handleSelectCorrect = (idx) => {
    setQuestionForm(prev => ({
      ...prev,
      options: prev.options.map((o, i) => ({ ...o, is_correct: i === idx })),
    }));
  };

  const handleAddOption = () => {
    setQuestionForm(prev => ({
      ...prev,
      options: [...prev.options, { text: '', is_correct: false }],
    }));
  };

  const handleRemoveOption = (idx) => {
    setQuestionForm(prev => {
      if (prev.options.length <= 2) return prev;
      const nextOpts = prev.options.filter((_, i) => i !== idx);
      if (!nextOpts.some(o => o.is_correct) && nextOpts.length > 0) {
        nextOpts[0] = { ...nextOpts[0], is_correct: true };
      }
      return { ...prev, options: nextOpts };
    });
  };

  const availableFoldersForQuestionForm = useMemo(() => {
    return folders.filter(f => {
      if (f.scope !== questionForm.scope) return false;
      if (questionForm.scope === 'personal') {
        const targetOwner = isAdmin ? (questionForm.ownerId || userId) : userId;
        return f.owner_id === targetOwner;
      }
      return isAdmin || f.owner_id === userId;
    });
  }, [folders, questionForm.scope, questionForm.ownerId, isAdmin, userId]);

  const handleSaveQuestion = async (e) => {
    e.preventDefault();
    setQuestionError('');

    const cleanText = questionForm.text.trim();
    if (!cleanText) {
      setQuestionError('El enunciado de la pregunta es obligatorio.');
      return;
    }

    const filledOpts = questionForm.options.filter(o => o.text.trim().length > 0);
    if (filledOpts.length < 2) {
      setQuestionError('Debes completar al menos 2 opciones de respuesta.');
      return;
    }
    const correctCount = filledOpts.filter(o => o.is_correct).length;
    if (correctCount !== 1) {
      setQuestionError('Marca exactamente una opción válida como respuesta correcta.');
      return;
    }

    setSavingQuestion(true);
    try {
      const targetOwnerId = isAdmin ? (questionForm.ownerId || userId) : userId;
      const folderStillValid = availableFoldersForQuestionForm.some(f => f.id === questionForm.folderId);
      const targetFolderId = folderStillValid ? questionForm.folderId : null;

      if (editingQuestion) {
        await updateBankQuestion(editingQuestion.id, {
          scope: questionForm.scope,
          ownerId: targetOwnerId,
          folderId: targetFolderId,
          questionType: questionForm.questionType,
          text: cleanText,
          options: filledOpts,
          explanation: questionForm.explanation,
          difficulty: questionForm.difficulty,
          tags: questionForm.tagsInput,
        });
        showToast('Pregunta actualizada correctamente.');
      } else {
        await createBankQuestion({
          ownerId: targetOwnerId,
          createdBy: userId,
          folderId: targetFolderId,
          scope: questionForm.scope,
          questionType: questionForm.questionType,
          text: cleanText,
          options: filledOpts,
          explanation: questionForm.explanation,
          difficulty: questionForm.difficulty,
          tags: questionForm.tagsInput,
        });
        showToast('Pregunta agregada a la biblioteca.');
      }
      setQuestionModalOpen(false);
      await loadBank();
    } catch (err) {
      setQuestionError(err.message || 'Error al guardar la pregunta.');
    } finally {
      setSavingQuestion(false);
    }
  };

  // ── COPIAR / ASIGNAR ──
  const openAssignModal = (item) => {
    setAssignModalItem(item);
    setAssignError('');
    setAssignForm({
      mode: 'copy',
      targetScope: isAdmin ? 'personal' : 'personal',
      targetOwnerId: isAdmin
        ? (teachers[0]?.id || userId)
        : userId,
      targetFolderId: '',
    });
  };

  const availableFoldersForAssign = useMemo(() => {
    return folders.filter(f => {
      if (f.scope !== assignForm.targetScope) return false;
      if (assignForm.targetScope === 'personal') {
        const owner = isAdmin ? assignForm.targetOwnerId : userId;
        return f.owner_id === owner;
      }
      return isAdmin || f.owner_id === userId;
    });
  }, [folders, assignForm.targetScope, assignForm.targetOwnerId, isAdmin, userId]);

  const handleConfirmAssign = async (e) => {
    e.preventDefault();
    if (!assignModalItem) return;
    setAssignError('');
    setSavingAssign(true);
    try {
      const targetOwnerId = isAdmin ? (assignForm.targetOwnerId || userId) : userId;
      const folderValid = availableFoldersForAssign.some(f => f.id === assignForm.targetFolderId);
      await duplicateOrAssignQuestion(assignModalItem, {
        mode: isAdmin ? assignForm.mode : 'copy',
        targetOwnerId,
        targetFolderId: folderValid ? assignForm.targetFolderId : null,
        targetScope: assignForm.targetScope,
        createdBy: userId,
      });
      showToast(
        assignForm.mode === 'move' && isAdmin
          ? 'Pregunta reasignada correctamente.'
          : 'Copia de la pregunta creada correctamente.'
      );
      setAssignModalItem(null);
      await loadBank();
    } catch (err) {
      setAssignError(err.message || 'No se pudo completar la operación.');
    } finally {
      setSavingAssign(false);
    }
  };

  // ── ELIMINAR ──
  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.type === 'folder') {
        await deleteBankFolder(deleteTarget.data.id);
        if (selectedFolderId === deleteTarget.data.id) setSelectedFolderId('all');
        showToast('Carpeta eliminada. Sus preguntas quedaron en "Sin carpeta".');
      } else {
        await deleteBankQuestion(deleteTarget.data.id);
        showToast('Pregunta eliminada de la biblioteca.');
      }
      setDeleteTarget(null);
      await loadBank();
    } catch (err) {
      showToast(err.message || 'No se pudo eliminar.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const renderFolderRow = (folder) => {
    const isActive = selectedFolderId === folder.id;
    const count = folderItemCounts[folder.id] || 0;
    const canEdit = canManageFolder(folder);
    return (
      <div
        key={folder.id}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.4rem',
          padding: '0.55rem 0.7rem',
          borderRadius: '8px',
          background: isActive ? 'rgba(252, 163, 17, 0.14)' : 'transparent',
          border: isActive ? '1px solid rgba(252, 163, 17, 0.45)' : '1px solid transparent',
          cursor: 'pointer',
          transition: 'all 0.15s ease',
        }}
        onClick={() => setSelectedFolderId(folder.id)}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0, flex: 1 }}>
          {folder.scope === 'shared'
            ? <Users size={15} color={isActive ? 'var(--gold-dark)' : '#0284c7'} style={{ flexShrink: 0 }} />
            : <Lock size={14} color={isActive ? 'var(--gold-dark)' : '#64748b'} style={{ flexShrink: 0 }} />}
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{
              fontSize: '0.82rem',
              fontWeight: isActive ? 700 : 600,
              color: 'var(--navy)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}>
              {folder.name}
            </div>
            {(isAdmin || folder.scope === 'shared') && (
              <div style={{ fontSize: '0.68rem', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {getOwnerLabel(folder.owner_id)}
              </div>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', flexShrink: 0 }}>
          <span style={{
            fontSize: '0.7rem',
            fontWeight: 700,
            color: isActive ? 'var(--gold-dark)' : '#64748b',
            background: isActive ? '#FFFFFF' : '#F1F5F9',
            padding: '1px 6px',
            borderRadius: '999px',
          }}>
            {count}
          </span>
          {canEdit && (
            <>
              <button
                type="button"
                title="Editar carpeta"
                onClick={(e) => { e.stopPropagation(); openEditFolder(folder); }}
                style={{ padding: '3px', color: '#64748b', borderRadius: '4px' }}
              >
                <Pencil size={12} />
              </button>
              <button
                type="button"
                title="Eliminar carpeta"
                onClick={(e) => { e.stopPropagation(); setDeleteTarget({ type: 'folder', data: folder }); }}
                style={{ padding: '3px', color: '#dc2626', borderRadius: '4px' }}
              >
                <Trash2 size={12} />
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.35rem', animation: 'fadeSlideUp 0.3s ease-out' }}>
      {/* TOAST */}
      {toast && (
        <div style={{
          position: 'fixed',
          bottom: '1.5rem',
          right: '1.5rem',
          zIndex: 100001,
          padding: '0.8rem 1.25rem',
          borderRadius: '10px',
          background: toast.type === 'error' ? '#991B1B' : '#14213D',
          color: '#FFFFFF',
          fontSize: '0.85rem',
          fontWeight: 600,
          boxShadow: '0 12px 28px rgba(0,0,0,0.22)',
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
        }}>
          {toast.type === 'error' ? <AlertTriangle size={16} color="#FCA5A5" /> : <CheckCircle2 size={16} color="#4ADE80" />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* ENCABEZADO */}
      <div style={{
        background: '#FFFFFF',
        borderRadius: '16px',
        padding: '1.4rem 1.75rem',
        border: '1px solid #E2E8F0',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '1rem',
        boxShadow: '0 1px 3px rgba(20, 33, 61, 0.03)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
          <div style={{
            width: '44px',
            height: '44px',
            borderRadius: '12px',
            background: 'var(--navy)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}>
            <Library size={22} color="var(--gold)" />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 800, color: 'var(--navy)' }}>
              Biblioteca de Preguntas
            </h1>
            <p style={{ margin: '3px 0 0 0', fontSize: '0.85rem', color: '#64748B' }}>
              {isAdmin
                ? 'Administra bancos institucionales, mesas compartidas y asigna preguntas a cualquier docente.'
                : 'Prepara y organiza tus preguntas por tema para reutilizarlas en cualquiera de tus cursos y diplomados.'}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={loadBank}
            className="btn btn-outline"
            style={{ background: '#FFFFFF', fontSize: '0.82rem', padding: '0.52rem 0.9rem' }}
            title="Actualizar biblioteca"
          >
            <RefreshCw size={14} /> <span>Actualizar</span>
          </button>
          <button
            type="button"
            disabled={migrationMissing}
            onClick={() => openCreateFolder(scopeFilter === 'shared' ? 'shared' : 'personal')}
            className="btn btn-outline"
            style={{ background: '#FFFFFF', fontSize: '0.82rem', padding: '0.52rem 1rem', borderColor: '#cbd5e1', color: 'var(--navy)' }}
          >
            <FolderPlus size={15} /> <span>Nueva Carpeta</span>
          </button>
          <button
            type="button"
            disabled={migrationMissing}
            onClick={openCreateQuestion}
            className="btn btn-primary"
            style={{ fontSize: '0.84rem', padding: '0.55rem 1.15rem' }}
          >
            <Plus size={16} color="var(--gold)" /> <span>Nueva Pregunta</span>
          </button>
        </div>
      </div>

      {/* ALERTA SI FALTA MIGRACIÓN SQL EN SUPABASE */}
      {migrationMissing && (
        <div style={{
          background: '#FFFBEB',
          border: '1.5px solid #FCD34D',
          borderRadius: '14px',
          padding: '1.35rem 1.5rem',
          display: 'flex',
          gap: '1rem',
          alignItems: 'flex-start',
        }}>
          <Database size={24} color="#B45309" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div style={{ fontSize: '0.86rem', color: '#78350F', lineHeight: 1.55 }}>
            <div style={{ fontWeight: 800, fontSize: '0.96rem', marginBottom: '0.35rem' }}>
              Migración SQL pendiente en Supabase Cloud
            </div>
            <p style={{ margin: '0 0 0.5rem 0' }}>
              Las tablas <code>question_bank_folders</code> y <code>question_bank_items</code> aún no existen en la base de datos conectada.
              Para habilitar la Biblioteca de Preguntas, abre el <strong>SQL Editor</strong> de tu proyecto Supabase y ejecuta el archivo:
            </p>
            <code style={{
              display: 'inline-block',
              background: '#FEF3C7',
              padding: '0.3rem 0.65rem',
              borderRadius: '6px',
              fontWeight: 700,
              color: '#92400E',
              border: '1px solid #FDE68A',
            }}>
              supabase/migrations/20261229010000_create_question_bank_system.sql
            </code>
          </div>
        </div>
      )}

      {loadError && !migrationMissing && (
        <div style={{
          background: '#FEF2F2',
          border: '1px solid #FCA5A5',
          borderRadius: '10px',
          padding: '0.85rem 1.15rem',
          color: '#991B1B',
          fontSize: '0.84rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
        }}>
          <AlertTriangle size={16} />
          <span>{loadError}</span>
        </div>
      )}

      {/* KPIS */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '1rem' }}>
        {[
          { label: 'Total disponibles', value: kpis.total, accent: 'var(--navy)', icon: <FileQuestion size={19} color="var(--navy)" />, bg: 'rgba(20,33,61,0.06)' },
          { label: isAdmin ? 'Bancos personales' : 'Mis preguntas', value: kpis.personal, accent: '#475569', icon: <Lock size={18} color="#475569" />, bg: '#F1F5F9' },
          { label: 'Mesas compartidas', value: kpis.shared, accent: '#0284C7', icon: <Users size={18} color="#0284C7" />, bg: '#E0F2FE' },
          { label: 'Usadas en clases', value: kpis.used, accent: '#D97706', icon: <Layers size={18} color="#D97706" />, bg: '#FEF3C7' },
        ].map(stat => (
          <div
            key={stat.label}
            style={{
              background: '#FFFFFF',
              borderRadius: '12px',
              padding: '1.1rem 1.25rem',
              border: '1px solid #E2E8F0',
              display: 'flex',
              alignItems: 'center',
              gap: '0.85rem',
              boxShadow: '0 1px 3px rgba(20,33,61,0.03)',
            }}
          >
            <div style={{
              width: '42px',
              height: '42px',
              borderRadius: '10px',
              background: stat.bg,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}>
              {stat.icon}
            </div>
            <div>
              <div style={{ fontSize: '0.74rem', fontWeight: 600, color: '#64748B' }}>{stat.label}</div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: stat.accent, lineHeight: 1.15 }}>{stat.value}</div>
            </div>
          </div>
        ))}
      </div>

      {/* CONTENIDO PRINCIPAL: 2 COLUMNAS */}
      {!migrationMissing && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(260px, 300px) minmax(0, 1fr)',
          gap: '1.25rem',
          alignItems: 'start',
        }} className="qb-layout">
          <style>{`
            @media (max-width: 900px) {
              .qb-layout { grid-template-columns: 1fr !important; }
            }
          `}</style>

          {/* COLUMNA IZQUIERDA: ALCANCE Y CARPETAS */}
          <aside style={{
            background: '#FFFFFF',
            borderRadius: '14px',
            border: '1px solid #E2E8F0',
            padding: '1rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.9rem',
            boxShadow: '0 1px 3px rgba(20,33,61,0.03)',
          }}>
            {/* Selector de alcance */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Alcance
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                {(isAdmin
                  ? [
                      { id: 'all', label: 'Todas' },
                      { id: 'shared', label: 'Compartidas' },
                      { id: 'by_teacher', label: 'Por profesor' },
                    ]
                  : [
                      { id: 'all', label: 'Todas' },
                      { id: 'personal', label: 'Mi Biblioteca' },
                      { id: 'shared', label: 'Compartidas' },
                    ]
                ).map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setScopeFilter(tab.id);
                      setSelectedFolderId('all');
                    }}
                    style={{
                      flex: 1,
                      padding: '0.4rem 0.55rem',
                      borderRadius: '7px',
                      border: scopeFilter === tab.id ? '1px solid var(--navy)' : '1px solid #E2E8F0',
                      background: scopeFilter === tab.id ? 'var(--navy)' : '#F8FAFC',
                      color: scopeFilter === tab.id ? '#FFFFFF' : '#475569',
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {isAdmin && scopeFilter === 'by_teacher' && (
              <div>
                <label htmlFor="qb-teacher-filter" style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#475569', marginBottom: '0.3rem' }}>
                  Filtrar por profesor:
                </label>
                <select
                  id="qb-teacher-filter"
                  value={selectedTeacherId}
                  onChange={(e) => { setSelectedTeacherId(e.target.value); setSelectedFolderId('all'); }}
                  style={{ width: '100%', padding: '0.48rem 0.65rem', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.82rem', background: '#FFFFFF' }}
                >
                  <option value="all">Todos los profesores</option>
                  {teachers.map(t => (
                    <option key={t.id} value={t.id}>{t.full_name || t.email}</option>
                  ))}
                </select>
              </div>
            )}

            {/* Accesos generales */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', paddingTop: '0.35rem', borderTop: '1px solid #F1F5F9' }}>
              <button
                type="button"
                onClick={() => setSelectedFolderId('all')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0.5rem 0.7rem',
                  borderRadius: '8px',
                  background: selectedFolderId === 'all' ? 'rgba(20, 33, 61, 0.08)' : 'transparent',
                  color: 'var(--navy)',
                  fontSize: '0.83rem',
                  fontWeight: selectedFolderId === 'all' ? 700 : 600,
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                  <Folder size={15} /> Todas las preguntas
                </span>
                <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748B', background: '#F1F5F9', padding: '1px 6px', borderRadius: '999px' }}>
                  {folderItemCounts.all}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedFolderId('none')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0.5rem 0.7rem',
                  borderRadius: '8px',
                  background: selectedFolderId === 'none' ? 'rgba(20, 33, 61, 0.08)' : 'transparent',
                  color: '#475569',
                  fontSize: '0.82rem',
                  fontWeight: selectedFolderId === 'none' ? 700 : 500,
                }}
              >
                <span>Sin carpeta</span>
                <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748B', background: '#F1F5F9', padding: '1px 6px', borderRadius: '999px' }}>
                  {folderItemCounts.none}
                </span>
              </button>
            </div>

            {/* Carpetas Personales */}
            {scopeFilter !== 'shared' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', paddingTop: '0.5rem', borderTop: '1px solid #F1F5F9' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 0.25rem', marginBottom: '0.2rem' }}>
                  <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    {isAdmin ? 'Bancos Personales' : 'Mis Carpetas'}
                  </span>
                  <button
                    type="button"
                    onClick={() => openCreateFolder('personal')}
                    title="Crear carpeta personal"
                    style={{ color: 'var(--navy)', fontSize: '0.72rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '2px' }}
                  >
                    <Plus size={13} /> Crear
                  </button>
                </div>
                {personalFolders.length === 0 ? (
                  <p style={{ fontSize: '0.76rem', color: '#94A3B8', margin: '0.2rem 0.25rem' }}>
                    Aún no hay carpetas personales.
                  </p>
                ) : personalFolders.map(renderFolderRow)}
              </div>
            )}

            {/* Mesas Compartidas */}
            {scopeFilter !== 'personal' && scopeFilter !== 'by_teacher' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', paddingTop: '0.5rem', borderTop: '1px solid #F1F5F9' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 0.25rem', marginBottom: '0.2rem' }}>
                  <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#0284C7', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Mesas Compartidas
                  </span>
                  <button
                    type="button"
                    onClick={() => openCreateFolder('shared')}
                    title="Crear mesa compartida"
                    style={{ color: '#0284C7', fontSize: '0.72rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '2px' }}
                  >
                    <Plus size={13} /> Crear
                  </button>
                </div>
                {sharedFolders.length === 0 ? (
                  <p style={{ fontSize: '0.76rem', color: '#94A3B8', margin: '0.2rem 0.25rem' }}>
                    Sin mesas compartidas todavía.
                  </p>
                ) : sharedFolders.map(renderFolderRow)}
              </div>
            )}
          </aside>

          {/* COLUMNA DERECHA: BUSCADOR Y LISTADO */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', minWidth: 0 }}>
            {/* Barra de filtros */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '14px',
              border: '1px solid #E2E8F0',
              padding: '0.9rem 1.1rem',
              display: 'flex',
              gap: '0.75rem',
              alignItems: 'center',
              flexWrap: 'wrap',
              boxShadow: '0 1px 3px rgba(20,33,61,0.03)',
            }}>
              <div style={{ position: 'relative', flex: '1 1 220px', minWidth: '180px' }}>
                <Search size={15} color="#64748B" style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)' }} />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar por enunciado, explicación, carpeta o etiqueta..."
                  style={{
                    width: '100%',
                    padding: '0.52rem 0.75rem 0.52rem 2.15rem',
                    borderRadius: '8px',
                    border: '1px solid #CBD5E1',
                    fontSize: '0.83rem',
                  }}
                />
              </div>

              <select
                aria-label="Filtrar por tipo de pregunta"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                style={{ padding: '0.5rem 0.7rem', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.81rem', background: '#FFFFFF', fontWeight: 600, color: 'var(--navy)' }}
              >
                <option value="all">Todos los tipos</option>
                <option value="single_choice">Opción múltiple</option>
                <option value="true_false">Verdadero / Falso</option>
              </select>

              <select
                aria-label="Filtrar por dificultad"
                value={difficultyFilter}
                onChange={(e) => setDifficultyFilter(e.target.value)}
                style={{ padding: '0.5rem 0.7rem', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.81rem', background: '#FFFFFF', fontWeight: 600, color: 'var(--navy)' }}
              >
                <option value="all">Toda dificultad</option>
                <option value="basic">Básica</option>
                <option value="intermediate">Intermedia</option>
                <option value="advanced">Avanzada</option>
              </select>
            </div>

            {/* Listado de preguntas */}
            {loading ? (
              <div style={{
                background: '#FFFFFF',
                borderRadius: '14px',
                border: '1px solid #E2E8F0',
                padding: '3rem 1.5rem',
                textAlign: 'center',
                color: '#64748B',
              }}>
                <RefreshCw size={26} className="spin" style={{ marginBottom: '0.6rem', color: 'var(--gold-dark)' }} />
                <div style={{ fontSize: '0.88rem', fontWeight: 600 }}>Cargando biblioteca de preguntas...</div>
              </div>
            ) : filteredItems.length === 0 ? (
              <div style={{
                background: '#FFFFFF',
                borderRadius: '14px',
                border: '1px dashed #CBD5E1',
                padding: '3rem 1.5rem',
                textAlign: 'center',
              }}>
                <div style={{
                  width: '54px',
                  height: '54px',
                  borderRadius: '14px',
                  background: '#F1F5F9',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 0.9rem',
                }}>
                  <Library size={26} color="#64748B" />
                </div>
                <h3 style={{ margin: '0 0 0.4rem', fontSize: '1.05rem', fontWeight: 800, color: 'var(--navy)' }}>
                  {items.length === 0 ? 'Tu biblioteca aún está vacía' : 'No hay preguntas que coincidan con el filtro'}
                </h3>
                <p style={{ margin: '0 auto 1.25rem', maxWidth: '440px', fontSize: '0.84rem', color: '#64748B' }}>
                  {items.length === 0
                    ? 'Crea carpetas por tema y agrega tus preguntas una por una para reutilizarlas en cualquier clase o diplomado.'
                    : 'Ajusta el buscador o los filtros de alcance, carpeta, tipo o dificultad.'}
                </p>
                {items.length === 0 && (
                  <button type="button" onClick={openCreateQuestion} className="btn btn-primary">
                    <Plus size={16} color="var(--gold)" /> <span>Crear primera pregunta</span>
                  </button>
                )}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                {filteredItems.map(item => {
                  const diff = DIFFICULTY_META[item.difficulty] || DIFFICULTY_META.intermediate;
                  const folder = item.folder_id ? folderNameMap[item.folder_id] : null;
                  const usageCount = usageCountMap[item.id] || 0;
                  const editable = canManageItem(item);
                  const opts = Array.isArray(item.options) ? item.options : [];

                  return (
                    <article
                      key={item.id}
                      style={{
                        background: '#FFFFFF',
                        borderRadius: '14px',
                        border: '1px solid #E2E8F0',
                        padding: '1.15rem 1.3rem',
                        boxShadow: '0 1px 3px rgba(20,33,61,0.03)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.8rem',
                      }}
                    >
                      {/* Meta superior */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            background: item.scope === 'shared' ? '#E0F2FE' : '#F1F5F9',
                            color: item.scope === 'shared' ? '#0369A1' : '#334155',
                          }}>
                            {item.scope === 'shared' ? <Users size={11} /> : <Lock size={11} />}
                            {item.scope === 'shared' ? 'Mesa Compartida' : 'Personal'}
                          </span>

                          <span style={{
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            background: 'rgba(20,33,61,0.06)',
                            color: 'var(--navy)',
                          }}>
                            {item.question_type === 'true_false' ? 'Verdadero / Falso' : 'Opción múltiple'}
                          </span>

                          <span style={{
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            background: diff.bg,
                            color: diff.color,
                            border: `1px solid ${diff.border}`,
                          }}>
                            {diff.label}
                          </span>

                          {folder && (
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '3px',
                              fontSize: '0.7rem',
                              fontWeight: 600,
                              color: '#475569',
                              background: '#F8FAFC',
                              border: '1px solid #E2E8F0',
                              padding: '2px 8px',
                              borderRadius: '999px',
                            }}>
                              <Folder size={11} /> {folder.name}
                            </span>
                          )}

                          {(isAdmin || item.scope === 'shared') && (
                            <span style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 500 }}>
                              Autor: <strong style={{ color: 'var(--navy)' }}>{getOwnerLabel(item.owner_id)}</strong>
                            </span>
                          )}

                          {usageCount > 0 && (
                            <span style={{
                              fontSize: '0.7rem',
                              fontWeight: 700,
                              padding: '2px 8px',
                              borderRadius: '999px',
                              background: '#FFFBEB',
                              color: '#B45309',
                              border: '1px solid #FDE68A',
                            }}>
                              Usada en {usageCount} {usageCount === 1 ? 'clase' : 'clases'}
                            </span>
                          )}
                        </div>

                        {/* Acciones */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
                          {editable && (
                            <button
                              type="button"
                              onClick={() => openEditQuestion(item)}
                              title="Editar pregunta"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '0.35rem 0.65rem',
                                borderRadius: '6px',
                                border: '1px solid #CBD5E1',
                                background: '#FFFFFF',
                                color: 'var(--navy)',
                                fontSize: '0.74rem',
                                fontWeight: 600,
                              }}
                            >
                              <Pencil size={12} /> <span>Editar</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => openAssignModal(item)}
                            title={isAdmin ? 'Copiar o asignar a otro profesor' : 'Copiar a mi biblioteca'}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '0.35rem 0.65rem',
                              borderRadius: '6px',
                              border: '1px solid #CBD5E1',
                              background: '#F8FAFC',
                              color: 'var(--navy)',
                              fontSize: '0.74rem',
                              fontWeight: 600,
                            }}
                          >
                            {isAdmin ? <ArrowRightLeft size={12} /> : <Copy size={12} />}
                            <span>{isAdmin ? 'Asignar / Copiar' : 'Duplicar'}</span>
                          </button>

                          {editable && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ type: 'question', data: item })}
                              title="Eliminar pregunta"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                padding: '0.38rem 0.55rem',
                                borderRadius: '6px',
                                border: '1px solid #FCA5A5',
                                background: '#FEF2F2',
                                color: '#DC2626',
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Enunciado */}
                      <div style={{ fontSize: '0.96rem', fontWeight: 700, color: 'var(--navy)', lineHeight: 1.45 }}>
                        {item.text}
                      </div>

                      {/* Opciones */}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.45rem' }}>
                        {opts.map((opt, oi) => (
                          <div
                            key={`${item.id}-opt-${oi}`}
                            style={{
                              padding: '0.45rem 0.7rem',
                              borderRadius: '8px',
                              fontSize: '0.82rem',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.45rem',
                              background: opt.is_correct ? '#F0FDF4' : '#F8FAFC',
                              border: opt.is_correct ? '1px solid #86EFAC' : '1px solid #E2E8F0',
                              color: opt.is_correct ? '#166534' : '#334155',
                              fontWeight: opt.is_correct ? 700 : 500,
                            }}
                          >
                            {opt.is_correct
                              ? <CheckCircle2 size={14} color="#16A34A" style={{ flexShrink: 0 }} />
                              : <span style={{ width: '14px', height: '14px', borderRadius: '50%', border: '1.5px solid #CBD5E1', flexShrink: 0 }} />}
                            <span>{opt.text}</span>
                          </div>
                        ))}
                      </div>

                      {/* Explicación y etiquetas */}
                      {(item.explanation || (item.tags && item.tags.length > 0)) && (
                        <div style={{
                          paddingTop: '0.6rem',
                          borderTop: '1px dashed #E2E8F0',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.45rem',
                        }}>
                          {item.explanation && (
                            <div style={{ fontSize: '0.8rem', color: '#475569', lineHeight: 1.45 }}>
                              <strong style={{ color: 'var(--navy)' }}>Retroalimentación:</strong> {item.explanation}
                            </div>
                          )}
                          {item.tags && item.tags.length > 0 && (
                            <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', alignItems: 'center' }}>
                              <Tag size={12} color="#94A3B8" />
                              {item.tags.map(tag => (
                                <span
                                  key={tag}
                                  style={{
                                    fontSize: '0.7rem',
                                    color: '#475569',
                                    background: '#F1F5F9',
                                    padding: '1px 7px',
                                    borderRadius: '6px',
                                    fontWeight: 600,
                                  }}
                                >
                                  #{tag}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: CREAR / EDITAR CARPETA */}
      {folderModalOpen && createPortal(
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 99999,
            padding: '1rem',
          }}
          onClick={() => setFolderModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              width: '100%',
              maxWidth: '480px',
              padding: '1.6rem',
              boxShadow: '0 20px 45px rgba(0,0,0,0.25)',
              position: 'relative',
            }}
          >
            <button
              type="button"
              onClick={() => setFolderModalOpen(false)}
              aria-label="Cerrar modal de carpeta"
              style={{
                position: 'absolute',
                top: '1.1rem',
                right: '1.1rem',
                background: '#F1F5F9',
                borderRadius: '50%',
                width: '32px',
                height: '32px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#64748B',
              }}
            >
              <X size={17} />
            </button>

            <h3 style={{ margin: '0 0 0.25rem', fontSize: '1.15rem', fontWeight: 800, color: 'var(--navy)' }}>
              {editingFolder ? 'Editar Carpeta / Banco' : 'Nueva Carpeta / Banco'}
            </h3>
            <p style={{ margin: '0 0 1.15rem', fontSize: '0.8rem', color: '#64748B' }}>
              Agrupa tus preguntas por tema, módulo o norma para encontrarlas fácilmente.
            </p>

            {folderError && (
              <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#991B1B', padding: '0.55rem 0.8rem', borderRadius: '8px', fontSize: '0.8rem', marginBottom: '0.85rem' }}>
                {folderError}
              </div>
            )}

            <form onSubmit={handleSaveFolder} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
              <div>
                <label htmlFor="folder-name" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--navy)', marginBottom: '0.3rem' }}>
                  Nombre de la carpeta *
                </label>
                <input
                  id="folder-name"
                  type="text"
                  required
                  value={folderForm.name}
                  onChange={(e) => setFolderForm(prev => ({ ...prev, name: e.target.value }))}
                  placeholder="Ej: Normativa RETILAP, Salas Limpias, Inversores FV"
                  style={{ width: '100%', padding: '0.58rem 0.75rem', border: '1px solid #CBD5E1', borderRadius: '8px' }}
                />
              </div>

              <div>
                <label htmlFor="folder-desc" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--navy)', marginBottom: '0.3rem' }}>
                  Descripción (opcional)
                </label>
                <textarea
                  id="folder-desc"
                  rows={2}
                  value={folderForm.description}
                  onChange={(e) => setFolderForm(prev => ({ ...prev, description: e.target.value }))}
                  placeholder="Breve nota sobre los temas que contiene este banco..."
                  style={{ width: '100%', padding: '0.55rem 0.75rem', border: '1px solid #CBD5E1', borderRadius: '8px', resize: 'vertical' }}
                />
              </div>

              <div>
                <span style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--navy)', marginBottom: '0.35rem' }}>
                  Visibilidad
                </span>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                  {[
                    { id: 'personal', label: 'Personal', desc: 'Solo dueño y Admin', icon: Lock },
                    { id: 'shared', label: 'Mesa Compartida', desc: 'Visible a todos los docentes', icon: Users },
                  ].map(opt => {
                    const Icon = opt.icon;
                    const active = folderForm.scope === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setFolderForm(prev => ({ ...prev, scope: opt.id }))}
                        style={{
                          padding: '0.6rem 0.7rem',
                          borderRadius: '8px',
                          border: active ? '1.5px solid var(--navy)' : '1px solid #CBD5E1',
                          background: active ? 'rgba(20,33,61,0.05)' : '#FFFFFF',
                          textAlign: 'left',
                          display: 'flex',
                          gap: '0.5rem',
                          alignItems: 'flex-start',
                        }}
                      >
                        <Icon size={15} color={active ? 'var(--navy)' : '#64748B'} style={{ marginTop: '2px', flexShrink: 0 }} />
                        <div>
                          <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--navy)' }}>{opt.label}</div>
                          <div style={{ fontSize: '0.68rem', color: '#64748B' }}>{opt.desc}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {isAdmin && folderForm.scope === 'personal' && (
                <div>
                  <label htmlFor="folder-owner" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--navy)', marginBottom: '0.3rem' }}>
                    Profesor propietario
                  </label>
                  <select
                    id="folder-owner"
                    value={folderForm.ownerId}
                    onChange={(e) => setFolderForm(prev => ({ ...prev, ownerId: e.target.value }))}
                    style={{ width: '100%', padding: '0.55rem 0.7rem', border: '1px solid #CBD5E1', borderRadius: '8px', background: '#FFFFFF' }}
                  >
                    <option value={userId}>Administrador (Mi cuenta)</option>
                    {teachers.map(t => (
                      <option key={t.id} value={t.id}>{t.full_name || t.email}</option>
                    ))}
                  </select>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.35rem' }}>
                <button type="button" onClick={() => setFolderModalOpen(false)} className="btn btn-outline">
                  Cancelar
                </button>
                <button type="submit" disabled={savingFolder} className="btn btn-primary">
                  {savingFolder ? 'Guardando...' : (editingFolder ? 'Guardar Cambios' : 'Crear Carpeta')}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL: CREAR / EDITAR PREGUNTA (FORMULARIO 1 A 1) */}
      {questionModalOpen && createPortal(
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.7)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 99999,
            padding: '1rem',
          }}
          onClick={() => setQuestionModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              width: '100%',
              maxWidth: '680px',
              maxHeight: '92vh',
              overflowY: 'auto',
              padding: '1.65rem',
              boxShadow: '0 24px 48px rgba(0,0,0,0.3)',
              position: 'relative',
            }}
          >
            <button
              type="button"
              onClick={() => setQuestionModalOpen(false)}
              aria-label="Cerrar modal de pregunta"
              style={{
                position: 'absolute',
                top: '1.15rem',
                right: '1.15rem',
                background: '#F1F5F9',
                borderRadius: '50%',
                width: '32px',
                height: '32px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#64748B',
              }}
            >
              <X size={17} />
            </button>

            <h3 style={{ margin: '0 0 0.2rem', fontSize: '1.2rem', fontWeight: 800, color: 'var(--navy)' }}>
              {editingQuestion ? 'Editar Pregunta en Biblioteca' : 'Nueva Pregunta en Biblioteca'}
            </h3>
            <p style={{ margin: '0 0 1.15rem', fontSize: '0.8rem', color: '#64748B' }}>
              Las preguntas guardadas aquí podrán reutilizarse en cualquier clase sin afectar el historial de notas.
            </p>

            {questionError && (
              <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#991B1B', padding: '0.6rem 0.85rem', borderRadius: '8px', fontSize: '0.82rem', marginBottom: '1rem' }}>
                {questionError}
              </div>
            )}

            <form onSubmit={handleSaveQuestion} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {/* Fila Alcance + Propietario (Admin) + Carpeta */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
                <div>
                  <label htmlFor="q-scope" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)', marginBottom: '0.28rem' }}>
                    Alcance
                  </label>
                  <select
                    id="q-scope"
                    value={questionForm.scope}
                    onChange={(e) => setQuestionForm(prev => ({ ...prev, scope: e.target.value, folderId: '' }))}
                    style={{ width: '100%', padding: '0.52rem 0.65rem', border: '1px solid #CBD5E1', borderRadius: '8px', background: '#FFFFFF' }}
                  >
                    <option value="personal">Personal</option>
                    <option value="shared">Mesa Compartida</option>
                  </select>
                </div>

                {isAdmin && questionForm.scope === 'personal' && (
                  <div>
                    <label htmlFor="q-owner" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)', marginBottom: '0.28rem' }}>
                      Profesor propietario
                    </label>
                    <select
                      id="q-owner"
                      value={questionForm.ownerId}
                      onChange={(e) => setQuestionForm(prev => ({ ...prev, ownerId: e.target.value, folderId: '' }))}
                      style={{ width: '100%', padding: '0.52rem 0.65rem', border: '1px solid #CBD5E1', borderRadius: '8px', background: '#FFFFFF' }}
                    >
                      <option value={userId}>Administrador (Mi cuenta)</option>
                      {teachers.map(t => (
                        <option key={t.id} value={t.id}>{t.full_name || t.email}</option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label htmlFor="q-folder" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)', marginBottom: '0.28rem' }}>
                    Carpeta / Tema
                  </label>
                  <select
                    id="q-folder"
                    value={questionForm.folderId}
                    onChange={(e) => setQuestionForm(prev => ({ ...prev, folderId: e.target.value }))}
                    style={{ width: '100%', padding: '0.52rem 0.65rem', border: '1px solid #CBD5E1', borderRadius: '8px', background: '#FFFFFF' }}
                  >
                    <option value="">Sin carpeta</option>
                    {availableFoldersForQuestionForm.map(f => (
                      <option key={f.id} value={f.id}>{f.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Tipo y Dificultad */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div>
                  <label htmlFor="q-type" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)', marginBottom: '0.28rem' }}>
                    Tipo de pregunta
                  </label>
                  <select
                    id="q-type"
                    value={questionForm.questionType}
                    onChange={(e) => handleQuestionTypeChange(e.target.value)}
                    style={{ width: '100%', padding: '0.52rem 0.65rem', border: '1px solid #CBD5E1', borderRadius: '8px', background: '#FFFFFF' }}
                  >
                    <option value="single_choice">Opción Múltiple (selección única)</option>
                    <option value="true_false">Verdadero / Falso</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="q-diff" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)', marginBottom: '0.28rem' }}>
                    Dificultad
                  </label>
                  <select
                    id="q-diff"
                    value={questionForm.difficulty}
                    onChange={(e) => setQuestionForm(prev => ({ ...prev, difficulty: e.target.value }))}
                    style={{ width: '100%', padding: '0.52rem 0.65rem', border: '1px solid #CBD5E1', borderRadius: '8px', background: '#FFFFFF' }}
                  >
                    <option value="basic">Básica</option>
                    <option value="intermediate">Intermedia</option>
                    <option value="advanced">Avanzada</option>
                  </select>
                </div>
              </div>

              {/* Enunciado */}
              <div>
                <label htmlFor="q-text" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)', marginBottom: '0.28rem' }}>
                  Enunciado de la pregunta *
                </label>
                <textarea
                  id="q-text"
                  required
                  rows={3}
                  value={questionForm.text}
                  onChange={(e) => setQuestionForm(prev => ({ ...prev, text: e.target.value }))}
                  placeholder="Redacta claramente la pregunta..."
                  style={{ width: '100%', padding: '0.6rem 0.75rem', border: '1px solid #CBD5E1', borderRadius: '8px', resize: 'vertical' }}
                />
              </div>

              {/* Opciones */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)' }}>
                    Opciones de respuesta (marca la correcta con el círculo verde) *
                  </span>
                  {questionForm.questionType === 'single_choice' && (
                    <button
                      type="button"
                      onClick={handleAddOption}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3px',
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        color: 'var(--navy)',
                        background: '#F1F5F9',
                        padding: '0.28rem 0.6rem',
                        borderRadius: '6px',
                      }}
                    >
                      <Plus size={13} /> Añadir opción
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {questionForm.options.map((opt, idx) => (
                    <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <button
                        type="button"
                        onClick={() => handleSelectCorrect(idx)}
                        title="Marcar como respuesta correcta"
                        style={{
                          width: '26px',
                          height: '26px',
                          borderRadius: '50%',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          border: opt.is_correct ? 'none' : '2px solid #CBD5E1',
                          background: opt.is_correct ? '#16A34A' : '#FFFFFF',
                          color: '#FFFFFF',
                        }}
                      >
                        {opt.is_correct && <Check size={15} strokeWidth={3} />}
                      </button>

                      <input
                        type="text"
                        value={opt.text}
                        disabled={questionForm.questionType === 'true_false'}
                        onChange={(e) => handleOptionChange(idx, e.target.value)}
                        placeholder={`Opción ${idx + 1}`}
                        style={{
                          flex: 1,
                          padding: '0.5rem 0.7rem',
                          borderRadius: '8px',
                          border: opt.is_correct ? '1.5px solid #16A34A' : '1px solid #CBD5E1',
                          background: questionForm.questionType === 'true_false' ? '#F1F5F9' : '#FFFFFF',
                        }}
                      />

                      {questionForm.questionType === 'single_choice' && questionForm.options.length > 2 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveOption(idx)}
                          title="Quitar opción"
                          style={{ padding: '0.4rem', color: '#DC2626' }}
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Explicación */}
              <div>
                <label htmlFor="q-explanation" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)', marginBottom: '0.28rem' }}>
                  Retroalimentación / Explicación pedagógica (opcional)
                </label>
                <textarea
                  id="q-explanation"
                  rows={2}
                  value={questionForm.explanation}
                  onChange={(e) => setQuestionForm(prev => ({ ...prev, explanation: e.target.value }))}
                  placeholder="Explica brevemente por qué esa respuesta es correcta (se mostrará al estudiante al finalizar)."
                  style={{ width: '100%', padding: '0.55rem 0.75rem', border: '1px solid #CBD5E1', borderRadius: '8px', resize: 'vertical' }}
                />
              </div>

              {/* Etiquetas */}
              <div>
                <label htmlFor="q-tags" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)', marginBottom: '0.28rem' }}>
                  Etiquetas (opcional, separadas por coma)
                </label>
                <input
                  id="q-tags"
                  type="text"
                  value={questionForm.tagsInput}
                  onChange={(e) => setQuestionForm(prev => ({ ...prev, tagsInput: e.target.value }))}
                  placeholder="Ej: retilap, calculo, quirofano, normativa"
                  style={{ width: '100%', padding: '0.52rem 0.75rem', border: '1px solid #CBD5E1', borderRadius: '8px' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.65rem', paddingTop: '0.5rem', borderTop: '1px solid #F1F5F9' }}>
                <button type="button" onClick={() => setQuestionModalOpen(false)} className="btn btn-outline">
                  Cancelar
                </button>
                <button type="submit" disabled={savingQuestion} className="btn btn-primary">
                  {savingQuestion ? 'Guardando...' : (editingQuestion ? 'Guardar Cambios' : 'Guardar Pregunta')}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL: COPIAR / ASIGNAR PREGUNTA */}
      {assignModalItem && createPortal(
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 99999,
            padding: '1rem',
          }}
          onClick={() => setAssignModalItem(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              width: '100%',
              maxWidth: '480px',
              padding: '1.6rem',
              boxShadow: '0 20px 45px rgba(0,0,0,0.25)',
              position: 'relative',
            }}
          >
            <button
              type="button"
              onClick={() => setAssignModalItem(null)}
              aria-label="Cerrar modal"
              style={{
                position: 'absolute',
                top: '1.1rem',
                right: '1.1rem',
                background: '#F1F5F9',
                borderRadius: '50%',
                width: '32px',
                height: '32px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#64748B',
              }}
            >
              <X size={17} />
            </button>

            <h3 style={{ margin: '0 0 0.25rem', fontSize: '1.15rem', fontWeight: 800, color: 'var(--navy)' }}>
              {isAdmin ? 'Asignar / Copiar Pregunta' : 'Copiar a mi Biblioteca'}
            </h3>
            <p style={{ margin: '0 0 1rem', fontSize: '0.8rem', color: '#64748B', lineHeight: 1.4 }}>
              "{assignModalItem.text.slice(0, 110)}{assignModalItem.text.length > 110 ? '...' : ''}"
            </p>

            {assignError && (
              <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#991B1B', padding: '0.55rem 0.8rem', borderRadius: '8px', fontSize: '0.8rem', marginBottom: '0.85rem' }}>
                {assignError}
              </div>
            )}

            <form onSubmit={handleConfirmAssign} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
              {isAdmin && (
                <div>
                  <span style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)', marginBottom: '0.35rem' }}>
                    Acción
                  </span>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                    {[
                      { id: 'copy', label: 'Copiar al destino', desc: 'Conserva la original' },
                      { id: 'move', label: 'Mover / Reasignar', desc: 'Cambia el propietario' },
                    ].map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setAssignForm(prev => ({ ...prev, mode: opt.id }))}
                        style={{
                          padding: '0.55rem 0.65rem',
                          borderRadius: '8px',
                          border: assignForm.mode === opt.id ? '1.5px solid var(--navy)' : '1px solid #CBD5E1',
                          background: assignForm.mode === opt.id ? 'rgba(20,33,61,0.05)' : '#FFFFFF',
                          textAlign: 'left',
                        }}
                      >
                        <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--navy)' }}>{opt.label}</div>
                        <div style={{ fontSize: '0.68rem', color: '#64748B' }}>{opt.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="assign-scope" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)', marginBottom: '0.28rem' }}>
                  Destino
                </label>
                <select
                  id="assign-scope"
                  value={assignForm.targetScope}
                  onChange={(e) => setAssignForm(prev => ({ ...prev, targetScope: e.target.value, targetFolderId: '' }))}
                  style={{ width: '100%', padding: '0.52rem 0.65rem', border: '1px solid #CBD5E1', borderRadius: '8px', background: '#FFFFFF' }}
                >
                  <option value="personal">Banco personal</option>
                  <option value="shared">Mesa Compartida</option>
                </select>
              </div>

              {isAdmin && assignForm.targetScope === 'personal' && (
                <div>
                  <label htmlFor="assign-owner" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)', marginBottom: '0.28rem' }}>
                    Profesor destino
                  </label>
                  <select
                    id="assign-owner"
                    value={assignForm.targetOwnerId}
                    onChange={(e) => setAssignForm(prev => ({ ...prev, targetOwnerId: e.target.value, targetFolderId: '' }))}
                    style={{ width: '100%', padding: '0.52rem 0.65rem', border: '1px solid #CBD5E1', borderRadius: '8px', background: '#FFFFFF' }}
                  >
                    <option value={userId}>Administrador (Mi cuenta)</option>
                    {teachers.map(t => (
                      <option key={t.id} value={t.id}>{t.full_name || t.email}</option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label htmlFor="assign-folder" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)', marginBottom: '0.28rem' }}>
                  Carpeta destino (opcional)
                </label>
                <select
                  id="assign-folder"
                  value={assignForm.targetFolderId}
                  onChange={(e) => setAssignForm(prev => ({ ...prev, targetFolderId: e.target.value }))}
                  style={{ width: '100%', padding: '0.52rem 0.65rem', border: '1px solid #CBD5E1', borderRadius: '8px', background: '#FFFFFF' }}
                >
                  <option value="">Sin carpeta</option>
                  {availableFoldersForAssign.map(f => (
                    <option key={f.id} value={f.id}>{f.name}</option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.35rem' }}>
                <button type="button" onClick={() => setAssignModalItem(null)} className="btn btn-outline">
                  Cancelar
                </button>
                <button type="submit" disabled={savingAssign} className="btn btn-primary">
                  {savingAssign ? 'Procesando...' : (isAdmin && assignForm.mode === 'move' ? 'Reasignar Pregunta' : 'Crear Copia')}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* CONFIRMACIÓN ELIMINAR */}
      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title={deleteTarget?.type === 'folder' ? 'Eliminar Carpeta' : 'Eliminar Pregunta'}
        message={
          deleteTarget?.type === 'folder'
            ? `¿Eliminar la carpeta "${deleteTarget?.data?.name}"?`
            : '¿Eliminar permanentemente esta pregunta de la biblioteca?'
        }
        note={
          deleteTarget?.type === 'folder'
            ? 'Las preguntas que están dentro NO se borran; pasarán a "Sin carpeta".'
            : 'Las clases donde ya fue importada conservarán su copia intacta y no afectará calificaciones previas.'
        }
        confirmText="Eliminar"
        cancelText="Cancelar"
        isDanger={true}
        loading={deleting}
      />
    </div>
  );
}
