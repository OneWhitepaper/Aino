import type { Translations } from './types'

type ThreadCopy = Translations['assistant']['thread']

// The error card's per-code title and body (lib/error-surface-copy.ts), keyed by error_surface.code.
export const deErrorCodes: Partial<ThreadCopy['errorCodes']> = {
  managed_operation_unknown: {
    title: 'Ergebnis der Anfrage unbestätigt',
    body: 'Die vollständige Antwort wurde nicht empfangen. Dein Chat und vorhandene Antwortteile sind gespeichert. Die Anfrage könnte bereits ausgeführt worden sein; Aino hat sie nicht automatisch erneut gesendet. Prüfe ausgeführte Aktionen, bevor du erneut sendest.'
  },
  managed_image_service_error: {
    title: 'Der Bilddienst hat einen Fehler gemeldet',
    body: 'Der Bilddienst hat statt eines Bildes einen Fehler gemeldet. Dein Chat ist gespeichert. Aino hat die Anfrage nicht erneut gesendet. Prüfe vor einem neuen Versuch deinen Verbrauch, falls du nicht weißt, ob Kosten angefallen sind.'
  },
  managed_image_delivery_error: {
    title: 'Das Bild konnte nicht lokal gespeichert werden',
    body: 'Der Bilddienst hat Bilddaten geliefert, aber Aino konnte sie nicht speichern. Prüfe den freien Speicherplatz und die Schreibberechtigungen. Aino hat kein weiteres Bild angefordert.'
  },
  managed_billing_unavailable: {
    title: 'Planstatus nicht verfügbar',
    body: 'Prüfen Sie Abonnement und Ablaufdatum unter Mein Konto. Senden Sie nach Wiederherstellung des Zugriffs erneut oder wählen Sie ein verfügbares Modell.'
  },
  managed_subscription_expired: {
    title: 'Ihr Plan ist abgelaufen',
    body: 'Verlängern Sie das Abonnement unter Mein Konto und senden Sie danach erneut, oder wählen Sie ein verfügbares Modell.'
  },
  managed_model_access_denied: {
    title: 'Dieses Modell ist für Ihr Konto nicht verfügbar',
    body: 'Ihr aktueller Plan oder Ihr Konto erlaubt dieses Modell nicht. Prüfen Sie Mein Konto oder wählen Sie ein verfügbares Modell.'
  },
  cron_session_read_only: {
    title: 'Dieser Chat gehört zu einer geplanten Aufgabe',
    body: 'Er führt nur diese Aufgabe aus, daher wurde Ihre Nachricht nicht ausgeführt. Starten Sie einen neuen Chat, um sie zu senden.'
  },
  session_read_only: {
    title: 'Dieser Chat ist schreibgeschützt',
    body: 'Er ist gespeicherter Verlauf, den Hermes anzeigen, aber nicht fortsetzen kann, daher wurde Ihre Nachricht nicht ausgeführt. Starten Sie einen neuen Chat, um sie zu senden.'
  },
  workspace_unavailable: {
    title: 'Der Ordner dieses Chats fehlt',
    body: 'Der Ordner, in dem dieser Chat arbeitet, wurde verschoben oder gelöscht, daher wurde Ihre Nachricht nicht ausgeführt. Legen Sie den Ordner neu an oder geben Sie dem Chat mit „In Projekt verschieben“ einen anderen, und versuchen Sie es dann erneut.'
  },
  launch_credentials_unavailable: {
    title: 'Der API-Schlüssel dieses Chats hat sich geändert',
    body: 'Dieser Chat wurde mit einem API-Schlüssel gestartet, der inzwischen geändert oder entfernt wurde, daher wurde Ihre Nachricht nicht gesendet. Ein offener Chat wechselt nie von selbst zu einem anderen Schlüssel. Wählen Sie „Neue Session starten“, um Ihren aktuellen Schlüssel zu verwenden.'
  },
  local_runtime_unavailable: {
    title: 'Lokaler Modellserver nicht erreichbar',
    body: 'Der lokale Modellserver läuft noch nicht: Er startet möglicherweise noch. Versuchen Sie es gleich noch einmal oder wechseln Sie zu einem anderen Modell.',
    bodyNoRetry:
      'Der lokale Modellserver ist ausgeschaltet. Starten Sie ihn in der Hermes-Desktop-App oder mit `hermes model` im Terminal, oder wechseln Sie zu einem anderen Modell.'
  }
}
