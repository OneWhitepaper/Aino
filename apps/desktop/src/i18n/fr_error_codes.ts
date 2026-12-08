import type { Translations } from './types'

type ThreadCopy = Translations['assistant']['thread']

// The error card's per-code title and body (lib/error-surface-copy.ts), keyed by error_surface.code.
export const frErrorCodes: Partial<ThreadCopy['errorCodes']> = {
  managed_operation_unknown: {
    title: 'Résultat de la demande non confirmé',
    body: 'La réponse complète n’a pas été reçue. La conversation et les éléments reçus sont conservés. La demande a peut-être été exécutée ; Aino ne l’a pas renvoyée automatiquement. Vérifiez les actions effectuées avant de décider de renvoyer la demande.'
  },
  managed_image_service_error: {
    title: 'Le service de génération d’images a renvoyé une erreur',
    body: 'Le service a renvoyé une erreur au lieu d’une image. Votre conversation a été enregistrée. Aino n’a pas renvoyé la demande. En cas de doute sur la facturation, consultez votre consommation avant de réessayer.'
  },
  managed_image_delivery_error: {
    title: 'Impossible d’enregistrer l’image sur cet appareil',
    body: 'Le service a renvoyé les données de l’image, mais Aino n’a pas pu les enregistrer. Vérifiez l’espace libre et les autorisations d’écriture. Aino n’a pas demandé une autre image.'
  },
  managed_billing_unavailable: {
    title: 'État de l’abonnement indisponible',
    body: 'Vérifiez votre abonnement et sa date d’expiration dans Mon compte. Une fois l’accès rétabli, renvoyez le message ou choisissez un modèle disponible.'
  },
  managed_subscription_expired: {
    title: 'Votre abonnement a expiré',
    body: 'Renouvelez l’abonnement dans Mon compte, puis renvoyez le message, ou choisissez un modèle disponible.'
  },
  managed_model_access_denied: {
    title: 'Ce modèle n’est pas accessible à votre compte',
    body: 'Votre abonnement ou votre compte actuel ne permet pas ce modèle. Consultez Mon compte ou choisissez un modèle disponible.'
  },
  cron_session_read_only: {
    title: 'Cette conversation appartient à une tâche planifiée',
    body: 'Elle n’exécute que cette tâche ; votre message n’a donc pas été exécuté. Démarrez une nouvelle conversation pour l’envoyer.'
  },
  session_read_only: {
    title: 'Cette conversation est en lecture seule',
    body: 'C’est un historique enregistré que Hermes peut afficher mais pas poursuivre ; votre message n’a donc pas été exécuté. Démarrez une nouvelle conversation pour l’envoyer.'
  },
  workspace_unavailable: {
    title: 'Le dossier de cette conversation a disparu',
    body: "Le dossier dans lequel travaille cette conversation a été déplacé ou supprimé ; votre message n'a donc pas été exécuté. Recréez le dossier ou utilisez « Déplacer vers un projet » pour lui en attribuer un autre, puis réessayez."
  },
  launch_credentials_unavailable: {
    title: 'La clé API de cette conversation a changé',
    body: "Cette conversation a démarré avec une clé API qui a depuis été modifiée ou supprimée ; votre message n'a donc pas été envoyé. Une conversation ouverte ne passe jamais d'elle-même à une autre clé. Utilisez « Démarrer une nouvelle session » pour utiliser votre clé actuelle."
  },
  local_runtime_unavailable: {
    title: 'Impossible de joindre le serveur de modèles local',
    body: 'Le serveur de modèles local ne tourne pas encore : il est peut-être encore en train de démarrer. Réessayez dans un instant, ou passez à un autre modèle.',
    bodyNoRetry:
      'Le serveur de modèles local est arrêté. Démarrez-le depuis l’application de bureau Hermes ou avec `hermes model` dans un terminal, ou passez à un autre modèle.'
  }
}
