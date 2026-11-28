// ============================================================
//  XV MORE - Subida de fotos y videos desde el QR de las mesas
//  Proyecto de Apps Script NUEVO (no es el de la tarjeta).
//  Los archivos se suben en partes directo a la carpeta de Drive.
// ============================================================

var CARPETA = "1ePxLg4jjDmUne9i3A0AA-mNjn-WDZYFb";   // misma carpeta de fotos de la tarjeta
var MAX_BYTES = 2 * 1024 * 1024 * 1024;              // 2 GB por archivo

function doPost(e) {
  try {
    var d = JSON.parse(e.postData.contents);
    if (d.accion === "iniciar") return json(iniciar(d));
    if (d.accion === "parte")   return json(subirParte(d));
    if (d.accion === "estado")  return json(estado(d));
    return json({ ok: false, error: "accion invalida" });
  } catch (err) {
    return json({ ok: false, error: String(err) });
  }
}

function doGet() {
  return json({ ok: true, servicio: "XV More - fotos" });
}

// Crea una sesión de subida en Drive y devuelve su dirección.
// El navegador sube las partes directo a esa dirección; si su navegador no lo permite,
// manda las partes por acá (subirParte).
function iniciar(d) {
  var size = Number(d.size) || 0;
  if (size <= 0 || size > MAX_BYTES) return { ok: false, error: "tamano invalido" };
  var mime = String(d.mime || "");
  if (!/^(image|video)\//.test(mime)) return { ok: false, error: "tipo no permitido" };

  var autor = limpiar(d.autor) || "Invitado";
  var orig  = limpiar(d.nombre).replace(/\s+/g, "_") || "archivo";
  var stamp = Utilities.formatDate(new Date(), "America/Argentina/Buenos_Aires", "yyyyMMdd-HHmmss");
  var nombre = stamp + " - " + autor + " - " + orig;

  var headers = {
    Authorization: "Bearer " + ScriptApp.getOAuthToken(),
    "X-Upload-Content-Type": mime,
    "X-Upload-Content-Length": String(size)
  };
  if (d.origen) headers["Origin"] = String(d.origen);

  var res = UrlFetchApp.fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true",
    {
      method: "post",
      contentType: "application/json; charset=UTF-8",
      payload: JSON.stringify({ name: nombre, parents: [CARPETA], mimeType: mime }),
      headers: headers,
      muteHttpExceptions: true
    }
  );
  var h = res.getAllHeaders();
  var url = h["Location"] || h["location"];
  if (!url) return { ok: false, error: "no se pudo iniciar: " + res.getResponseCode() + " " + res.getContentText().slice(0, 200) };
  return { ok: true, url: url };
}

// Ruta alternativa: recibe una parte (base64) y la reenvía a la sesión de Drive.
function subirParte(d) {
  if (!/^https:\/\/www\.googleapis\.com\/upload\/drive\//.test(String(d.url))) return { ok: false, error: "url invalida" };
  var bytes = Utilities.base64Decode(d.data);
  var res = UrlFetchApp.fetch(d.url, {
    method: "put",
    contentType: "application/octet-stream",
    payload: bytes,
    headers: { "Content-Range": "bytes " + d.inicio + "-" + (d.inicio + bytes.length - 1) + "/" + d.total },
    followRedirects: false,
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  if (code === 308) return { ok: true, fin: false };
  if (code === 200 || code === 201) return { ok: true, fin: true };
  return { ok: false, error: "parte rechazada: " + code };
}

// Pregunta a Drive cuántos bytes recibió de una sesión (para retomar sin repetir).
function estado(d) {
  if (!/^https:\/\/www\.googleapis\.com\/upload\/drive\//.test(String(d.url))) return { ok: false, error: "url invalida" };
  var res = UrlFetchApp.fetch(d.url, {
    method: "put",
    headers: { "Content-Range": "bytes */" + d.total },
    followRedirects: false,
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  if (code === 200 || code === 201) return { ok: true, fin: true, recibido: Number(d.total) };
  if (code === 308) {
    var h = res.getAllHeaders();
    var range = h["Range"] || h["range"];   // ej: "bytes=0-8388607"
    var recibido = range ? Number(String(range).split("-")[1]) + 1 : 0;
    return { ok: true, fin: false, recibido: recibido };
  }
  return { ok: false, error: "estado: " + code };
}

function limpiar(s) {
  return String(s || "").replace(/[^\wÁÉÍÓÚÜÑáéíóúüñ .\-]/g, "").trim().slice(0, 60);
}

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// Ejecutá esta función UNA vez desde el editor para dar los permisos.
// Crea y borra un archivo de prueba: así Google pide permiso de ESCRITURA en Drive
// (sin esto, el script queda con permiso de solo lectura y la subida falla con 403).
function autorizar() {
  var carpeta = DriveApp.getFolderById(CARPETA);
  var prueba = carpeta.createFile("prueba-permisos.txt", "ok");
  prueba.setTrashed(true);
  UrlFetchApp.fetch("https://www.googleapis.com/discovery/v1/apis/drive/v3/rest", { muteHttpExceptions: true });
  Logger.log("Listo. Permisos de escritura dados en: " + carpeta.getName());
}
