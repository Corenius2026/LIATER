import { supabase } from '@/lib/supabaseClient';

/**
 * Servicio: questionBankService
 * Gestiona carpetas/bancos personales y mesas compartidas de preguntas,
 * asignación/copia por administradores y trazabilidad de uso en clases.
 */

export function isMissingTableError(error) {
  if (!error) return false;
  const code = String(error.code || '').toUpperCase();
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache')
  );
}

/**
 * Normaliza etiquetas ingresadas como cadena separada por comas o arreglo.
 */
export function normalizeTags(tagsInput) {
  if (Array.isArray(tagsInput)) {
    return Array.from(
      new Set(
        tagsInput
          .map(t => String(t || '').trim())
          .filter(Boolean)
          .slice(0, 12)
      )
    );
  }
  if (typeof tagsInput === 'string') {
    return Array.from(
      new Set(
        tagsInput
          .split(',')
          .map(t => t.trim())
          .filter(Boolean)
          .slice(0, 12)
      )
    );
  }
  return [];
}

/**
 * Normaliza opciones de una pregunta de biblioteca en [{ text, is_correct }].
 */
export function normalizeOptions(options = [], questionType = 'single_choice') {
  if (questionType === 'true_false') {
    const firstIsTrue = Boolean(options?.[0]?.is_correct);
    const secondIsTrue = Boolean(options?.[1]?.is_correct);
    const trueSelected = secondIsTrue && !firstIsTrue ? false : true;
    return [
      { text: 'Verdadero', is_correct: trueSelected },
      { text: 'Falso', is_correct: !trueSelected },
    ];
  }

  return (options || [])
    .map(o => ({
      text: String(o?.text || '').trim(),
      is_correct: Boolean(o?.is_correct),
    }))
    .filter(o => o.text.length > 0);
}

/**
 * Lista los profesores activos/registrados para asignación desde Admin.
 */
export async function fetchBankTeachers() {
  const { data, error } = await supabase
    .from('users_profile')
    .select('id, full_name, email, role, is_active')
    .eq('role', 'teacher')
    .order('full_name', { ascending: true });

  if (error) {
    console.warn('[questionBankService] Error cargando profesores:', error.message);
    return [];
  }
  return data || [];
}

/**
 * Obtiene carpetas, preguntas, propietarios y estadísticas de uso en clases.
 * Nota: RLS controla automáticamente el alcance para profesores; admin ve todo.
 */
export async function fetchQuestionBankData() {
  const [foldersRes, itemsRes] = await Promise.all([
    supabase
      .from('question_bank_folders')
      .select('*')
      .order('scope', { ascending: false })
      .order('name', { ascending: true }),
    supabase
      .from('question_bank_items')
      .select('*')
      .eq('is_archived', false)
      .order('updated_at', { ascending: false }),
  ]);

  if (isMissingTableError(foldersRes.error) || isMissingTableError(itemsRes.error)) {
    return {
      migrationMissing: true,
      folders: [],
      items: [],
      ownersMap: {},
      usageCountMap: {},
      error: null,
    };
  }

  if (foldersRes.error) {
    return {
      migrationMissing: false,
      folders: [],
      items: [],
      ownersMap: {},
      usageCountMap: {},
      error: foldersRes.error.message || 'Error al cargar carpetas de la biblioteca.',
    };
  }

  if (itemsRes.error) {
    return {
      migrationMissing: false,
      folders: foldersRes.data || [],
      items: [],
      ownersMap: {},
      usageCountMap: {},
      error: itemsRes.error.message || 'Error al cargar preguntas de la biblioteca.',
    };
  }

  const folders = foldersRes.data || [];
  const items = itemsRes.data || [];

  // Mapear propietarios (owner_id / created_by)
  const profileIds = Array.from(
    new Set(
      [
        ...folders.map(f => f.owner_id),
        ...folders.map(f => f.created_by),
        ...items.map(i => i.owner_id),
        ...items.map(i => i.created_by),
      ].filter(Boolean)
    )
  );

  const ownersMap = {};
  if (profileIds.length > 0) {
    try {
      const { data: profiles } = await supabase
        .from('users_profile')
        .select('id, full_name, email, role')
        .in('id', profileIds);
      (profiles || []).forEach(p => {
        ownersMap[p.id] = p;
      });
    } catch (err) {
      console.warn('[questionBankService] No se pudieron resolver propietarios:', err);
    }
  }

  // Contar en cuántas actividades/clases se ha usado cada pregunta
  const usageCountMap = {};
  if (items.length > 0) {
    try {
      const { data: usageRows, error: usageErr } = await supabase
        .from('activity_questions')
        .select('id, activity_id, source_bank_question_id')
        .not('source_bank_question_id', 'is', null);

      if (!usageErr && usageRows) {
        const byBankId = {};
        usageRows.forEach(row => {
          const bid = row.source_bank_question_id;
          if (!bid) return;
          if (!byBankId[bid]) byBankId[bid] = new Set();
          byBankId[bid].add(row.activity_id || row.id);
        });
        Object.keys(byBankId).forEach(bid => {
          usageCountMap[bid] = byBankId[bid].size;
        });
      }
    } catch {
      // Si la columna source_bank_question_id aún no existe, devolvemos mapa vacío
    }
  }

  return {
    migrationMissing: false,
    folders,
    items,
    ownersMap,
    usageCountMap,
    error: null,
  };
}

/**
 * Crea una carpeta o mesa compartida de preguntas.
 */
export async function createBankFolder({ name, description = '', scope = 'personal', ownerId, createdBy }) {
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('El nombre de la carpeta es obligatorio.');
  if (!ownerId) throw new Error('Debes indicar el propietario de la carpeta.');

  const { data, error } = await supabase
    .from('question_bank_folders')
    .insert([{
      name: cleanName,
      description: String(description || '').trim() || null,
      scope: scope === 'shared' ? 'shared' : 'personal',
      owner_id: ownerId,
      created_by: createdBy || ownerId,
    }])
    .select()
    .single();

  if (error) throw error;
  return data;
}

/**
 * Actualiza una carpeta. Si cambia el alcance o el propietario, sincroniza las preguntas internas
 * para mantener consistencia con las políticas RLS.
 */
export async function updateBankFolder(folderId, { name, description, scope, ownerId }) {
  if (!folderId) throw new Error('ID de carpeta requerido.');
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('El nombre de la carpeta es obligatorio.');

  const nextScope = scope === 'shared' ? 'shared' : 'personal';
  const payload = {
    name: cleanName,
    description: String(description || '').trim() || null,
    scope: nextScope,
    updated_at: new Date().toISOString(),
  };
  if (ownerId) payload.owner_id = ownerId;

  const { data, error } = await supabase
    .from('question_bank_folders')
    .update(payload)
    .eq('id', folderId)
    .select()
    .single();

  if (error) throw error;

  // Sincronizar scope y owner_id en los items contenidos en la carpeta
  const itemSync = {
    scope: nextScope,
    updated_at: new Date().toISOString(),
  };
  if (ownerId) itemSync.owner_id = ownerId;

  const { error: syncErr } = await supabase
    .from('question_bank_items')
    .update(itemSync)
    .eq('folder_id', folderId);

  if (syncErr) {
    console.warn('[questionBankService] Advertencia sincronizando items de carpeta:', syncErr.message);
  }

  return data;
}

/**
 * Elimina una carpeta (las preguntas quedan como "Sin carpeta" por ON DELETE SET NULL).
 */
export async function deleteBankFolder(folderId) {
  if (!folderId) throw new Error('ID de carpeta requerido.');
  const { error } = await supabase
    .from('question_bank_folders')
    .delete()
    .eq('id', folderId);
  if (error) throw error;
  return true;
}

/**
 * Crea una pregunta reutilizable en la biblioteca.
 */
export async function createBankQuestion({
  ownerId,
  createdBy,
  folderId = null,
  scope = 'personal',
  questionType = 'single_choice',
  text,
  options,
  explanation = '',
  difficulty = 'intermediate',
  tags = [],
}) {
  const cleanText = String(text || '').trim();
  if (!cleanText) throw new Error('El enunciado de la pregunta es obligatorio.');
  if (!ownerId) throw new Error('Debes indicar el propietario de la pregunta.');

  const validType = questionType === 'true_false' ? 'true_false' : 'single_choice';
  const normalizedOpts = normalizeOptions(options, validType);
  if (normalizedOpts.length < 2) {
    throw new Error('Debes incluir al menos 2 opciones válidas.');
  }
  const correctCount = normalizedOpts.filter(o => o.is_correct).length;
  if (correctCount !== 1) {
    throw new Error('Debes marcar exactamente una opción como correcta.');
  }

  const validDifficulty = ['basic', 'intermediate', 'advanced'].includes(difficulty)
    ? difficulty
    : 'intermediate';

  const { data, error } = await supabase
    .from('question_bank_items')
    .insert([{
      owner_id: ownerId,
      created_by: createdBy || ownerId,
      folder_id: folderId || null,
      scope: scope === 'shared' ? 'shared' : 'personal',
      question_type: validType,
      text: cleanText,
      options: normalizedOpts,
      explanation: String(explanation || '').trim() || null,
      difficulty: validDifficulty,
      tags: normalizeTags(tags),
      is_archived: false,
    }])
    .select()
    .single();

  if (error) throw error;
  return data;
}

/**
 * Actualiza una pregunta existente en la biblioteca.
 */
export async function updateBankQuestion(questionId, updates = {}) {
  if (!questionId) throw new Error('ID de pregunta requerido.');

  const payload = { updated_at: new Date().toISOString() };

  if (updates.text !== undefined) {
    const cleanText = String(updates.text || '').trim();
    if (!cleanText) throw new Error('El enunciado de la pregunta es obligatorio.');
    payload.text = cleanText;
  }

  const qType = updates.questionType || updates.question_type;
  if (qType !== undefined) {
    payload.question_type = qType === 'true_false' ? 'true_false' : 'single_choice';
  }

  if (updates.options !== undefined) {
    const typeForOpts = payload.question_type || 'single_choice';
    const normalizedOpts = normalizeOptions(updates.options, typeForOpts);
    if (normalizedOpts.length < 2) {
      throw new Error('Debes incluir al menos 2 opciones válidas.');
    }
    const correctCount = normalizedOpts.filter(o => o.is_correct).length;
    if (correctCount !== 1) {
      throw new Error('Debes marcar exactamente una opción como correcta.');
    }
    payload.options = normalizedOpts;
  }

  if (updates.explanation !== undefined) {
    payload.explanation = String(updates.explanation || '').trim() || null;
  }

  if (updates.difficulty !== undefined) {
    payload.difficulty = ['basic', 'intermediate', 'advanced'].includes(updates.difficulty)
      ? updates.difficulty
      : 'intermediate';
  }

  if (updates.tags !== undefined) {
    payload.tags = normalizeTags(updates.tags);
  }

  if (updates.folderId !== undefined) {
    payload.folder_id = updates.folderId || null;
  } else if (updates.folder_id !== undefined) {
    payload.folder_id = updates.folder_id || null;
  }

  if (updates.scope !== undefined) {
    payload.scope = updates.scope === 'shared' ? 'shared' : 'personal';
  }

  if (updates.ownerId !== undefined) {
    payload.owner_id = updates.ownerId;
  } else if (updates.owner_id !== undefined) {
    payload.owner_id = updates.owner_id;
  }

  const { data, error } = await supabase
    .from('question_bank_items')
    .update(payload)
    .eq('id', questionId)
    .select()
    .single();

  if (error) throw error;
  return data;
}

/**
 * Elimina definitivamente una pregunta de la biblioteca.
 * En activity_questions, source_bank_question_id pasa a NULL (ON DELETE SET NULL),
 * por lo que los intentos e historial de clases nunca se pierden.
 */
export async function deleteBankQuestion(questionId) {
  if (!questionId) throw new Error('ID de pregunta requerido.');
  const { error } = await supabase
    .from('question_bank_items')
    .delete()
    .eq('id', questionId);
  if (error) throw error;
  return true;
}

/**
 * Copia o reasigna/mueve una pregunta a otro profesor, carpeta o Mesa Compartida.
 */
export async function duplicateOrAssignQuestion(
  question,
  { mode = 'copy', targetOwnerId, targetFolderId = null, targetScope = 'personal', createdBy }
) {
  if (!question?.id) throw new Error('Pregunta inválida.');
  if (!targetOwnerId) throw new Error('Debes seleccionar un profesor o propietario destino.');

  const cleanScope = targetScope === 'shared' ? 'shared' : 'personal';

  if (mode === 'move') {
    const { data, error } = await supabase
      .from('question_bank_items')
      .update({
        owner_id: targetOwnerId,
        folder_id: targetFolderId || null,
        scope: cleanScope,
        updated_at: new Date().toISOString(),
      })
      .eq('id', question.id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  return createBankQuestion({
    ownerId: targetOwnerId,
    createdBy: createdBy || targetOwnerId,
    folderId: targetFolderId || null,
    scope: cleanScope,
    questionType: question.question_type || 'single_choice',
    text: question.text,
    options: Array.isArray(question.options) ? question.options : [],
    explanation: question.explanation || '',
    difficulty: question.difficulty || 'intermediate',
    tags: Array.isArray(question.tags) ? question.tags : [],
  });
}

/**
 * Consulta qué preguntas del banco ya se han usado en la clase actual y en otras clases
 * del mismo programa para mostrar alertas en el selector.
 */
export async function fetchClassUsageContext(classId) {
  const result = {
    programId: null,
    usedInThisClass: new Set(),
    usedInSameProgram: new Map(), // bankItemId -> string[] (títulos de clase)
  };
  if (!classId) return result;

  try {
    const { data: currentCls } = await supabase
      .from('class_sessions')
      .select('id, program_id')
      .eq('id', classId)
      .maybeSingle();

    const programId = currentCls?.program_id || null;
    result.programId = programId;

    let classIds = [classId];
    const classTitleMap = {};

    if (programId) {
      const { data: progClasses } = await supabase
        .from('class_sessions')
        .select('id, title')
        .eq('program_id', programId);

      if (progClasses && progClasses.length > 0) {
        classIds = progClasses.map(c => c.id);
        progClasses.forEach(c => {
          classTitleMap[c.id] = c.title || 'Clase';
        });
      }
    }

    const { data: acts } = await supabase
      .from('class_activities')
      .select('id, class_id')
      .in('class_id', classIds);

    if (!acts || acts.length === 0) return result;

    const actToClass = {};
    acts.forEach(a => {
      actToClass[a.id] = a.class_id;
    });

    const { data: qRows, error: qErr } = await supabase
      .from('activity_questions')
      .select('activity_id, source_bank_question_id')
      .in('activity_id', acts.map(a => a.id))
      .not('source_bank_question_id', 'is', null);

    if (qErr || !qRows) return result;

    qRows.forEach(row => {
      const bankId = row.source_bank_question_id;
      const cid = actToClass[row.activity_id];
      if (!bankId || !cid) return;

      if (cid === classId) {
        result.usedInThisClass.add(bankId);
      } else {
        const title = classTitleMap[cid] || 'Otra clase';
        const existing = result.usedInSameProgram.get(bankId) || [];
        if (!existing.includes(title)) {
          existing.push(title);
          result.usedInSameProgram.set(bankId, existing);
        }
      }
    });
  } catch (err) {
    console.warn('[questionBankService] Advertencia cargando contexto de uso:', err);
  }

  return result;
}
