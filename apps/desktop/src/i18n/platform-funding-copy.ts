import type { TranslationOverrides } from './define-locale'
import type { BundledLocale } from './types'

export const platformFundingCopy = {
  de: {
    platformWallet: {
      personalAvailable: 'Persönliches Guthaben',
      fundingSource: 'Aktuelle Abbuchungsreihenfolge',
      fundingUnknown:
        'Die Zahlungsquelle konnte nicht bestätigt werden. Persönliches Guthaben ist für diese Anfrage möglicherweise nicht verfügbar.',
      personalNotSelected: 'Für aktuelle Anfragen wird kein persönliches Guthaben verwendet.',
      team: 'Ausgewähltes Team',
      teamBalance: 'Teamguthaben',
      memberRemaining: 'Ihr verbleibendes Teamlimit',
      reservationNotice:
        'Ausgegebene und reservierte Beträge sind bereits abgezogen. Jede Anfrage benötigt weiterhin eine ausreichende Deckung.',
      teamInactive: 'Die Teammitgliedschaft ist nicht aktiv.',
      teamUnavailable: 'Kein nutzbares Team ausgewählt; persönliches Guthaben wird nicht automatisch verwendet.',
      fundingModes: {
        personal_first: 'Persönliches Guthaben zuerst',
        personal_only: 'Nur persönliches Guthaben',
        team_first: 'Teamlimit zuerst',
        team_only: 'Nur Teamlimit',
        subscription_first: 'Abonnement zuerst',
        subscription_only: 'Nur Abonnement'
      }
    },
    assistant: {
      thread: {
        errorCodes: {
          managed_funding_unavailable: {
            title: 'Keine Zahlungsfreigabe für diese Anfrage',
            body: 'Prüfen Sie unter Mein Konto die Zahlungsquelle, den Modellzugriff und das verfügbare Reservierungsbudget. Ein positives Guthaben allein reicht möglicherweise nicht für die Reservierung. Aino hat die Anfrage nicht automatisch erneut gesendet.'
          }
        }
      }
    }
  },
  es: {
    platformWallet: {
      personalAvailable: 'Saldo personal',
      fundingSource: 'Orden de cobro actual',
      fundingUnknown:
        'No se ha podido confirmar la fuente de pago. Puede que el saldo personal no esté disponible para esta solicitud.',
      personalNotSelected: 'El saldo personal no se usará para las solicitudes actuales.',
      team: 'Equipo seleccionado',
      teamBalance: 'Saldo del equipo',
      memberRemaining: 'Tu cuota de equipo restante',
      reservationNotice:
        'Los importes gastados y reservados ya están descontados. Cada solicitud sigue necesitando fondos suficientes para su autorización.',
      teamInactive: 'La pertenencia al equipo no está activa.',
      teamUnavailable: 'No hay un equipo disponible seleccionado; no se usará automáticamente el saldo personal.',
      fundingModes: {
        personal_first: 'Primero el saldo personal',
        personal_only: 'Solo saldo personal',
        team_first: 'Primero la cuota del equipo',
        team_only: 'Solo cuota del equipo',
        subscription_first: 'Primero la suscripción',
        subscription_only: 'Solo suscripción'
      }
    },
    assistant: {
      thread: {
        errorCodes: {
          managed_funding_unavailable: {
            title: 'Pago no autorizado para esta solicitud',
            body: 'Revisa la fuente de pago, el acceso al modelo y el presupuesto disponible para reservas en Mi cuenta. Un saldo positivo puede no cubrir la reserva de la solicitud. Aino no ha reenviado la solicitud automáticamente.'
          }
        }
      }
    }
  },
  fr: {
    platformWallet: {
      personalAvailable: 'Solde personnel',
      fundingSource: 'Ordre de facturation actuel',
      fundingUnknown:
        'Impossible de confirmer la source de paiement. Le solde personnel peut ne pas être disponible pour cette demande.',
      personalNotSelected: 'Le solde personnel ne sera pas utilisé pour les demandes actuelles.',
      team: 'Équipe sélectionnée',
      teamBalance: 'Solde de l’équipe',
      memberRemaining: 'Votre quota d’équipe restant',
      reservationNotice:
        'Les montants dépensés et réservés sont déjà déduits. Chaque demande nécessite toujours une autorisation avec des fonds suffisants.',
      teamInactive: 'L’adhésion à l’équipe n’est pas active.',
      teamUnavailable:
        'Aucune équipe disponible n’est sélectionnée ; le solde personnel ne sera pas utilisé automatiquement.',
      fundingModes: {
        personal_first: 'Solde personnel en priorité',
        personal_only: 'Solde personnel uniquement',
        team_first: 'Quota d’équipe en priorité',
        team_only: 'Quota d’équipe uniquement',
        subscription_first: 'Abonnement en priorité',
        subscription_only: 'Abonnement uniquement'
      }
    },
    assistant: {
      thread: {
        errorCodes: {
          managed_funding_unavailable: {
            title: 'Paiement non autorisé pour cette demande',
            body: 'Vérifiez la source de paiement, l’accès au modèle et le budget disponible pour les réservations dans Mon compte. Un solde positif peut ne pas suffire à la réservation. Aino n’a pas renvoyé automatiquement la demande.'
          }
        }
      }
    }
  },
  ja: {
    platformWallet: {
      personalAvailable: '個人ウォレット残高',
      fundingSource: '現在の引き落とし順序',
      fundingUnknown: '支払い元を確認できません。このリクエストでは個人残高を利用できない場合があります。',
      personalNotSelected: '現在のリクエストには個人ウォレット残高を使用しません。',
      team: '選択中のチーム',
      teamBalance: 'チームウォレット残高',
      memberRemaining: 'あなたのチーム残り利用枠',
      reservationNotice:
        '使用済み金額と予約済み金額は差し引き済みです。各リクエストには十分な利用枠による承認が必要です。',
      teamInactive: 'チームのメンバー資格が有効ではありません。',
      teamUnavailable: '利用可能なチームが選択されていません。個人残高には自動で切り替わりません。',
      fundingModes: {
        personal_first: '個人残高を優先',
        personal_only: '個人残高のみ',
        team_first: 'チーム利用枠を優先',
        team_only: 'チーム利用枠のみ',
        subscription_first: 'サブスクリプションを優先',
        subscription_only: 'サブスクリプションのみ'
      }
    },
    assistant: {
      thread: {
        errorCodes: {
          managed_funding_unavailable: {
            title: 'このリクエストの支払いが承認されませんでした',
            body: 'マイアカウントで支払い元、モデルへのアクセス権、予約に使える予算を確認してください。残高がプラスでもリクエストの予約額に足りない場合があります。Aino はリクエストを自動再送していません。'
          }
        }
      }
    }
  },
  ru: {
    platformWallet: {
      personalAvailable: 'Личный баланс',
      fundingSource: 'Текущий порядок списания',
      fundingUnknown: 'Не удалось подтвердить источник оплаты. Личный баланс может быть недоступен для этого запроса.',
      personalNotSelected: 'Личный баланс не будет использоваться для текущих запросов.',
      team: 'Выбранная команда',
      teamBalance: 'Баланс команды',
      memberRemaining: 'Ваш оставшийся лимит команды',
      reservationNotice:
        'Потраченные и зарезервированные суммы уже вычтены. Для каждого запроса по-прежнему требуется достаточно средств для авторизации.',
      teamInactive: 'Членство в команде неактивно.',
      teamUnavailable: 'Доступная команда не выбрана; автоматического перехода на личный баланс не будет.',
      fundingModes: {
        personal_first: 'Сначала личный баланс',
        personal_only: 'Только личный баланс',
        team_first: 'Сначала лимит команды',
        team_only: 'Только лимит команды',
        subscription_first: 'Сначала подписка',
        subscription_only: 'Только подписка'
      }
    },
    assistant: {
      thread: {
        errorCodes: {
          managed_funding_unavailable: {
            title: 'Оплата этого запроса не авторизована',
            body: 'В разделе «Мой аккаунт» проверьте источник оплаты, доступ к модели и доступный бюджет резервирования. Положительного баланса может не хватить для резервирования запроса. Aino не отправлял запрос повторно автоматически.'
          }
        }
      }
    }
  },
  ar: {
    platformWallet: {
      personalAvailable: 'رصيد المحفظة الشخصية',
      fundingSource: 'ترتيب الخصم الحالي',
      fundingUnknown: 'تعذّر تأكيد مصدر الدفع. قد لا يكون الرصيد الشخصي متاحًا لهذا الطلب.',
      personalNotSelected: 'لن يُستخدم رصيد المحفظة الشخصية للطلبات الحالية.',
      team: 'الفريق المحدد',
      teamBalance: 'رصيد محفظة الفريق',
      memberRemaining: 'حصتك المتبقية من رصيد الفريق',
      reservationNotice: 'تم خصم المبالغ المصروفة والمحجوزة بالفعل. لا يزال كل طلب يحتاج إلى تفويض برصيد كافٍ.',
      teamInactive: 'عضوية الفريق غير نشطة.',
      teamUnavailable: 'لم يتم اختيار فريق متاح؛ لن يُستخدم الرصيد الشخصي تلقائيًا.',
      fundingModes: {
        personal_first: 'الرصيد الشخصي أولًا',
        personal_only: 'الرصيد الشخصي فقط',
        team_first: 'حصة الفريق أولًا',
        team_only: 'حصة الفريق فقط',
        subscription_first: 'الاشتراك أولًا',
        subscription_only: 'الاشتراك فقط'
      }
    },
    assistant: {
      thread: {
        errorCodes: {
          managed_funding_unavailable: {
            title: 'لم تتم الموافقة على تمويل هذا الطلب',
            body: 'تحقق من مصدر الدفع وصلاحية الوصول إلى النموذج والميزانية المتاحة للحجز في حسابي. قد لا يكفي الرصيد الموجب لتغطية حجز الطلب. لم يُعِد Aino إرسال الطلب تلقائيًا.'
          }
        }
      }
    }
  },
  'zh-hant': {
    assistant: {
      thread: {
        errorCodes: {
          managed_funding_unavailable: {
            title: '本次請求未獲額度授權',
            body: '請在「我的帳戶」檢查扣款來源、模型權限及可預留額度。餘額大於零不代表足以預留本次請求的費用。Aino 不會自動重送這次請求。'
          }
        }
      }
    }
  }
} satisfies Partial<Record<BundledLocale, TranslationOverrides>>
