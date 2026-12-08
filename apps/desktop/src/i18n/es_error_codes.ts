import type { Translations } from './types'

type ThreadCopy = Translations['assistant']['thread']

// The error card's per-code title and body (lib/error-surface-copy.ts), keyed by error_surface.code.
export const esErrorCodes: Partial<ThreadCopy['errorCodes']> = {
  managed_operation_unknown: {
    title: 'Resultado de la solicitud sin confirmar',
    body: 'No se recibió la respuesta completa. La conversación y el contenido recibido se han guardado. La solicitud podría haberse ejecutado; Aino no la ha reenviado automáticamente. Comprueba las acciones realizadas antes de decidir si la envías de nuevo.'
  },
  managed_image_service_error: {
    title: 'El servicio de imágenes devolvió un error',
    body: 'El servicio devolvió un error en lugar de una imagen. Tu conversación se ha guardado. Aino no volvió a enviar la solicitud. Si no sabes si se te cobró, revisa el consumo antes de volver a intentarlo.'
  },
  managed_image_delivery_error: {
    title: 'No se pudo guardar la imagen en el dispositivo',
    body: 'El servicio devolvió datos de imagen, pero Aino no pudo guardarlos. Comprueba el espacio disponible y los permisos de almacenamiento. Aino no solicitó otra imagen.'
  },
  managed_billing_unavailable: {
    title: 'Estado del plan no disponible',
    body: 'Consulta la suscripción y su vencimiento en Mi cuenta. Cuando recuperes el acceso, vuelve a enviar el mensaje o elige un modelo disponible.'
  },
  managed_subscription_expired: {
    title: 'Tu plan ha vencido',
    body: 'Renueva la suscripción en Mi cuenta y vuelve a enviar el mensaje, o elige un modelo disponible.'
  },
  managed_model_access_denied: {
    title: 'Tu cuenta no puede usar este modelo',
    body: 'Tu plan o cuenta actual no permite usar este modelo. Consulta Mi cuenta o elige un modelo disponible.'
  },
  cron_session_read_only: {
    title: 'Este chat pertenece a una tarea programada',
    body: 'Solo ejecuta esa tarea, así que tu mensaje no se ejecutó. Empieza un chat nuevo para enviarlo.'
  },
  session_read_only: {
    title: 'Este chat es de solo lectura',
    body: 'Es historial guardado que Hermes puede mostrar pero no continuar, así que tu mensaje no se ejecutó. Empieza un chat nuevo para enviarlo.'
  },
  workspace_unavailable: {
    title: 'La carpeta de este chat ya no existe',
    body: 'La carpeta en la que trabaja este chat se movió o se eliminó, así que tu mensaje no se ejecutó. Vuelve a crear la carpeta o usa «Mover a proyecto» para darle otra al chat, y vuelve a intentarlo.'
  },
  launch_credentials_unavailable: {
    title: 'La clave de API de este chat cambió',
    body: 'Este chat se inició con una clave de API que desde entonces cambió o se eliminó, así que tu mensaje no se envió. Un chat abierto nunca cambia por sí solo a otra clave. Usa «Iniciar sesión nueva» para usar tu clave actual.'
  },
  local_runtime_unavailable: {
    title: 'No se puede acceder al servidor de modelos local',
    body: 'El servidor de modelos local aún no está en ejecución: puede que todavía se esté iniciando. Reintenta en un momento o cambia a otro modelo.',
    bodyNoRetry:
      'El servidor de modelos local está apagado. Inícialo desde la app de escritorio de Hermes o con `hermes model` en una terminal, o cambia a otro modelo.'
  }
}
