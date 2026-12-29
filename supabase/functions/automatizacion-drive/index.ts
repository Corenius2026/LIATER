import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// ─── CORS ──────────────────────────────────────────────────────────────────
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-cron-secret, x-automation-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// ─── Normaliza el drive_folder_id: acepta URL completa o solo el ID ────────
function normalizeDriveFolderId(raw: string): string {
  const urlMatch = raw.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (urlMatch) return urlMatch[1];

  const queryMatch = raw.match(/^([a-zA-Z0-9_-]+)/);
  if (queryMatch) return queryMatch[1];

  return raw.trim();
}

// ─── Handler Principal ─────────────────────────────────────────────────────
Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Método no permitido" }, 405);
  }

  // ── Autenticación: Soporta DRIVE_AUTOMATION_SECRET o DRIVE_CRON_SECRET ──
  const incomingSecret = (
    req.headers.get("x-automation-secret") ||
    req.headers.get("x-cron-secret") ||
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    ""
  ).trim();

  const expectedSecret = (
    Deno.env.get("DRIVE_AUTOMATION_SECRET") ||
    Deno.env.get("DRIVE_CRON_SECRET") ||
    ""
  ).trim();

  if (!expectedSecret) {
    console.error("DRIVE_AUTOMATION_SECRET no está configurado en Supabase -> Edge Functions -> Secrets");
    return jsonResponse(
      { ok: false, error: "DRIVE_AUTOMATION_SECRET no configurado en Supabase Secrets" },
      500,
    );
  }

  if (!incomingSecret || incomingSecret !== expectedSecret) {
    return jsonResponse(
      {
        ok: false,
        error: "No autorizado. El secreto en Apps Script no coincide con DRIVE_AUTOMATION_SECRET en Supabase.",
        secret_recibido_longitud: incomingSecret.length,
      },
      401,
    );
  }

  // ── Leer body ────────────────────────────────────────────────────────────
  let body: {
    drive_folder_id?: unknown;
    folder_name?: unknown;
    doc_name?: unknown;
    video_url?: unknown;
    video_file_id?: unknown;
    program_name?: unknown;
    program_folder_id?: unknown;
    program_type?: unknown;
    program_year?: unknown;
    session_number?: unknown;
    class_number?: unknown;
    program_topic?: unknown;
  };

  try {
    body = await req.json();
  } catch {
    return jsonResponse(
      { ok: false, error: "El cuerpo de la solicitud no contiene JSON válido" },
      400,
    );
  }

  const rawFolderId =
    typeof body.drive_folder_id === "string"
      ? body.drive_folder_id.trim()
      : "";

  if (!rawFolderId) {
    return jsonResponse(
      { ok: false, error: "El campo drive_folder_id es obligatorio" },
      400,
    );
  }

  const folderId = normalizeDriveFolderId(rawFolderId);
  const rawFolderName = typeof body.folder_name === "string" ? body.folder_name.trim() : "";
  const folderName = rawFolderName.replace(/\s*\((?:recurring|recurrente)\)/gi, "").trim();
  const rawDocName = typeof body.doc_name === "string" ? body.doc_name.trim() : "";
  const docName = rawDocName.replace(/\s*\((?:recurring|recurrente)\)/gi, "").trim();
  const programName = typeof body.program_name === "string" ? body.program_name.trim() : "";
  const programFolderId = typeof body.program_folder_id === "string" ? normalizeDriveFolderId(body.program_folder_id) : "";
  const programType = typeof body.program_type === "string" ? body.program_type.trim() : "";
  const programYear = typeof body.program_year === "string" ? body.program_year.trim() : "";
  const programTopic = typeof body.program_topic === "string" ? body.program_topic.trim() : "";
  const sessionNum = typeof body.session_number === "number" ? body.session_number : (typeof body.session_number === "string" ? parseInt(body.session_number, 10) : null);
  const classNum = typeof body.class_number === "number" ? body.class_number : (typeof body.class_number === "string" ? parseInt(body.class_number, 10) : 1);

  // Normalizar URL del video de la clase si viene en el payload
  let videoUrl = typeof body.video_url === "string" ? body.video_url.trim() : "";
  const rawVideoFileId = typeof body.video_file_id === "string" ? body.video_file_id.trim() : "";
  if (!videoUrl && rawVideoFileId) {
    videoUrl = `https://drive.google.com/file/d/${rawVideoFileId}/preview`;
  } else if (videoUrl && videoUrl.includes("drive.google.com/file/d/")) {
    const fileIdMatch = videoUrl.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (fileIdMatch) {
      videoUrl = `https://drive.google.com/file/d/${fileIdMatch[1]}/preview`;
    }
  }

  // ── Cliente admin de Supabase (service_role) ────────────────────────────
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseServiceKey =
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
    Deno.env.get("SERVICE_ROLE_KEY") ||
    Deno.env.get("SUPABASE_SERVICE_KEY") ||
    "";

  if (!supabaseUrl || !supabaseServiceKey) {
    console.error("Faltan variables de entorno SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY");
    return jsonResponse(
      { ok: false, error: "Configuración interna incompleta: falta SUPABASE_SERVICE_ROLE_KEY" },
      500,
    );
  }

  const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
    auth: { persistSession: false },
  });

  // ── Buscar la clase estrictamente por drive_folder_id asignado en la web ──
  let session: { id: string; title: string; video_url?: string | null; drive_folder_id?: string | null } | null = null;

  try {
    const { data: directMatch } = await supabaseAdmin
      .from("class_sessions")
      .select("id, title, video_url, drive_folder_id, order_index")
      .or(`drive_folder_id.eq.${folderId},drive_folder_id.ilike.%${folderId}%`)
      .limit(1)
      .maybeSingle();

    if (directMatch) {
      session = directMatch;
    }
  } catch (err) {
    console.warn("Búsqueda por drive_folder_id falló:", err);
  }

  // ── Si no se encontró por folderId directo, intentar resolver por Programa ──
  if (!session && (programFolderId || programName)) {
    try {
      let matchedProg: { id: string; title: string; drive_folder_id?: string | null } | null = null;

      if (programFolderId) {
        const { data: pMatch } = await supabaseAdmin
          .from("diploma_programs")
          .select("id, title, drive_folder_id")
          .or(`drive_folder_id.eq.${programFolderId},drive_folder_id.ilike.%${programFolderId}%`)
          .maybeSingle();
        if (pMatch) matchedProg = pMatch;
      }

      if (!matchedProg && (programName || programTopic || folderName)) {
        const { data: progs } = await supabaseAdmin
          .from("diploma_programs")
          .select("id, title, drive_folder_id");

        if (progs && progs.length > 0) {
          const normProg = ((programName || "") + " " + (programTopic || "") + " " + (folderName || "")).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s*\((?:recurring|recurrente)\)/gi, "");
          for (const p of progs) {
            const normTitle = (p.title || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
            if (normTitle && (normProg.includes(normTitle) || normTitle.includes(normProg))) {
              matchedProg = p;
              break;
            }

            // Buscar raíces clave semánticas
            const roots = ["hospit", "deport", "fotovol", "fv", "ilum"];
            for (const r of roots) {
              if (normProg.includes(r) && normTitle.includes(r)) {
                matchedProg = p;
                break;
              }
            }
            if (matchedProg) break;

            // Buscar palabras clave significativas
            const words = normProg.split(/[\s\-_]+/).filter((w: string) => w.length > 3 && !['cur', 'dip', 'ilum', 'liater', 'curso', 'diplomado', '2026', '2025', 'recurring', 'recurrente'].includes(w));
            for (const w of words) {
              if (normTitle.includes(w)) {
                matchedProg = p;
                break;
              }
            }
            if (matchedProg) break;
          }
        }
      }

      if (matchedProg) {
        // Si el programa no tenía vinculado su drive_folder_id, asociarlo automáticamente
        if (programFolderId && (!matchedProg.drive_folder_id || !matchedProg.drive_folder_id.includes(programFolderId))) {
          await supabaseAdmin
            .from("diploma_programs")
            .update({ drive_folder_id: `https://drive.google.com/drive/folders/${programFolderId}` })
            .eq("id", matchedProg.id);
        }

        // 1. Si viene sessionNum, intentar vincular por la sesión temática (subtopic)
        if (sessionNum) {
          const { data: pSubtopics } = await supabaseAdmin
            .from("subtopics")
            .select("id, title, order_index")
            .eq("program_id", matchedProg.id);

          if (pSubtopics && pSubtopics.length > 0) {
            const targetSub = pSubtopics.find(s => s.order_index === sessionNum || (s.title && (s.title.toLowerCase().includes(`sesion ${sessionNum}`) || s.title.toLowerCase().includes(`sesión ${sessionNum}`) || s.title.toLowerCase().includes(`semana ${sessionNum}`))));
            if (targetSub) {
              const { data: subClasses } = await supabaseAdmin
                .from("class_sessions")
                .select("id, title, video_url, drive_folder_id, order_index")
                .eq("subtopic_id", targetSub.id)
                .order("order_index", { ascending: true });

              if (subClasses && subClasses.length > 0) {
                session = subClasses.find(c => c.order_index === classNum) || subClasses[0];
                if (session) {
                  console.log(`Clase '${session.title}' vinculada por Sesión #${sessionNum} (Subtema: '${targetSub.title}') y Clase #${classNum}.`);
                }
              }
            }
          }
        }

        // 2. Si aún no se encontró, buscar entre todas las clases del programa
        if (!session) {
          const { data: pClasses } = await supabaseAdmin
            .from("class_sessions")
            .select("id, title, video_url, drive_folder_id, order_index")
            .eq("program_id", matchedProg.id)
            .order("order_index", { ascending: true });

          if (pClasses && pClasses.length > 0) {
            // Intentar coincidencia por número de orden en el nombre de la carpeta o archivo
            const numMatch = (folderName + " " + docName).match(/(?:clase|sesion|session|modulo|c|s)\s*#?\s*(\d+)/i) || (folderName + " " + docName).match(/\b(\d+)\b/);
            if (numMatch) {
              const num = parseInt(numMatch[1], 10);
              session = pClasses.find(c => c.order_index === num) || null;
            }

            // Si el programa tiene exactamente 1 clase y no hay número explícito
            if (!session && pClasses.length === 1) {
              session = pClasses[0];
            }

            // Si aún no, buscar coincidencia por título
            if (!session) {
              const normF = (folderName + " " + docName).toLowerCase();
              session = pClasses.find(c => normF.includes((c.title || "").toLowerCase())) || null;
            }

            if (session) {
              console.log(`Clase '${session.title}' vinculada por contexto de programa '${matchedProg.title}'.`);
            }
          }
        }
      }
    } catch (errP) {
      console.warn("Resolución por contexto de programa falló:", errP);
    }
  }

  // Si la carpeta de Google Drive NO está asignada a ninguna clase en la base de datos
  if (!session) {
    const { data: sampleClasses } = await supabaseAdmin
      .from("class_sessions")
      .select("id, title, order_index, drive_folder_id")
      .order("order_index", { ascending: true })
      .limit(10);

    const disponibles = (sampleClasses || [])
      .map((c: { title: string; order_index: number; drive_folder_id: string | null }) => 
        `[#${c.order_index || '?'}] ${c.title} (${c.drive_folder_id ? '✓ Carpeta vinculada' : '⚠️ Sin carpeta'})`
      )
      .join(", ");

    return jsonResponse(
      {
        ok: false,
        error: `La carpeta de Google Drive '${folderName}' (ID: ${folderId}) NO está asignada a ninguna clase en la plataforma LIATER. Por favor crea o edita la clase en el Panel de Administración y pégale este enlace de carpeta para poder sincronizar sus grabaciones de video. Clases registradas: ${disponibles || 'Ninguna'}.`,
        drive_folder_id: folderId,
        doc_name: docName,
        folder_name: folderName,
        program_name: programName || null,
        program_folder_id: programFolderId || null
      },
      404,
    );
  }

  // ── Comprobar si el video ya está vinculado ──────────────────────────────
  const videoAlreadyLinked = Boolean(
    videoUrl &&
    session.video_url === videoUrl &&
    session.drive_folder_id === folderId
  );

  let updatedRows = null;
  // Solo actualizar si hay un cambio real en video_url o drive_folder_id
  if (!videoAlreadyLinked && (session.drive_folder_id !== folderId || (videoUrl && session.video_url !== videoUrl))) {
    try {
      const updateData: Record<string, unknown> = {
        drive_folder_id: folderId,
      };
      if (videoUrl) {
        updateData.video_url = videoUrl;
      }
      const { data, error: updateErr } = await supabaseAdmin
        .from("class_sessions")
        .update(updateData)
        .eq("id", session.id)
        .select();

      if (updateErr) {
        console.error("Error actualizando class_sessions:", updateErr);
        return jsonResponse(
          {
            ok: false,
            error: `Error al actualizar class_sessions en la BD: ${updateErr.message}`,
            class_id: session.id,
            class_title: session.title,
          },
          500,
        );
      }
      updatedRows = data;
      console.log(`Clase '${session.title}' (${session.id}) actualizada con éxito:`, updatedRows);
    } catch (err) {
      console.error("Excepción actualizando class_sessions:", err);
      return jsonResponse(
        {
          ok: false,
          error: `Excepción al actualizar class_sessions: ${err instanceof Error ? err.message : String(err)}`,
          class_id: session.id,
        },
        500,
      );
    }
  }

  const classId = session.id as string;
  const classTitle = (session.title as string) || "Clase";

  return jsonResponse({
    ok: true,
    updated_only: true,
    already_synced: videoAlreadyLinked,
    class_id: classId,
    class_title: classTitle,
    video_url: videoUrl || session.video_url || null,
    updated_data: updatedRows,
    message: videoAlreadyLinked
      ? `El video de la clase '${classTitle}' ya estaba previamente vinculado.`
      : (videoUrl
        ? `Grabación de video y carpeta de Drive vinculados exitosamente a '${classTitle}'.`
        : `Carpeta de Drive vinculada a '${classTitle}'.`),
  });
});
