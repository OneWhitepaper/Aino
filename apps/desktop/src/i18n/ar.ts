import { mergeTranslations } from '@hermes/shared/i18n'

import { accountPage } from './account-page'
import { appearancePage } from './appearance-page'
import { arArtifacts } from './ar_artifacts'
import { arAssistant } from './ar_assistant'
import { arBoot } from './ar_boot'
import { arCapabilities } from './ar_capabilities'
import { arChat } from './ar_chat'
import { arChrome } from './ar_chrome'
import { arCommandCenter } from './ar_command_center'
import { arCommon } from './ar_common'
import { arConnectors } from './ar_connectors'
import { arDiagnostics } from './ar_diagnostics'
import { arFirstRun } from './ar_first_run'
import { arInbox } from './ar_inbox'
import { arSettings } from './ar_settings'
import { defineLocale, type TranslationOverrides } from './define-locale'
import { executionModeCopy } from './execution-mode'
import { homeGuidance } from './home-guidance'
import { messagingDirectory } from './messaging-directory'
import { messagingOnboarding } from './messaging-onboarding'
import { notificationCenterCopy } from './notification-center'
import { runtimeFeatureCopy } from './runtime-feature-copy'
import { toolPanel } from './tool-panel'
import { workspacePage } from './workspace-page'

const arBaseOverrides = {
  gatewayGroupOpen: {
    opening: 'جارٍ فتح محادثة المجموعة…',
    lookupFailed: 'تعذّر العثور على هذه المجموعة على البوابة. حاول مجددًا.',
    missing: 'لم تعد محادثة المجموعة هذه موجودة.'
  },
  notificationCenter: notificationCenterCopy['ar'],
  platformModels: {
    permanent: 'بلا انتهاء',
    reauthorize: 'إعادة تفويض هذا الجهاز',
    reauthorizeDescription: 'استبدل تفويض النماذج لهذا الجهاز. سجّل الدخول مجددًا إذا انتهت جلسة الإدارة.',
    deviceRevoked: 'تم إلغاء وصول هذا الجهاز إلى النماذج. أعد تفويضه من إعدادات النماذج.'
  },
  platformDevices: { expired: 'منتهي الصلاحية' },
  appearancePage: appearancePage.ar,
  home: homeGuidance.ar,
  toolPanel: toolPanel['ar'],
  executionMode: executionModeCopy.ar,
  workspacePage: workspacePage.ar,
  accountPage: accountPage['ar'],
  platformRecharge: {
    description: 'تُحسب المبالغ تلقائيًا بعد الإدخال. راجع مبلغ الدفع والمبلغ الذي سيُضاف إلى الرصيد قبل الدفع.',
    quote: 'جارٍ حساب المبالغ…',
    create: 'المتابعة للدفع',
    payAmount: 'المبلغ المطلوب دفعه',
    creditAmount: 'المبلغ المضاف إلى الرصيد'
  },
  connectorOffer: {
    heading: 'الاحتفاظ بالتطبيقات المتصلة',
    body: 'سجّل الدخول بحساب Nous مجاني للاحتفاظ بالتطبيقات التي ربطتها، مثل Gmail أو Slack، في حسابك.'
  },

  catalog: {
    enable: 'تفعيل',
    disable: 'تعطيل',
    originalDescription: 'الوصف الأصلي',
    skillInstructions: 'تعليمات المهارة',
    startHere: 'ابدأ من هنا',
    featuredHint: 'تعرّف على وظيفة المهارة ثم أضفها عند الحاجة.',
    browseHint: 'تصفّح حسب الغرض وراجع التفاصيل قبل الإضافة.',
    installedHint: 'أدر الإمكانات المفعّلة لهذا المساعد. تُطبق التغييرات على المحادثات الجديدة.',
    installedKind: (kind: string) => `المثبّتة: ${kind}`,
    howToUse: 'طريقة الاستخدام',
    usageHint: 'راجع تعليمات المهارة أو وثائق المصدر لمعرفة طريقة الاستخدام والخطوات.',
    capabilityGuide: 'حول هذه الإمكانات',
    capabilityGuideDescription:
      'توفر المهارات الخطوات والمعرفة. توسع الإضافات الوظائف وتربط الموصلات الخدمات الخارجية وتحدد مجموعات الأدوات ما يمكن لهذا المساعد استخدامه.',

    pageTitle: 'المهارات والأدوات',
    pageDescription: 'أضف المعرفة وسير العمل والقدرات الخارجية إلى وكلائك.',
    add: 'إضافة',
    added: 'تمت الإضافة',
    discover: 'اكتشف',
    featured: 'مميزة',
    explorePlugins: 'استكشف الإضافات',
    exploreSkills: 'استكشف المهارات',
    mostStarred: 'الأكثر حصولًا على نجوم',
    newest: 'الأحدث',
    recentlyUpdated: 'المحدثة مؤخرًا',
    mostUsed: 'الأكثر استخدامًا',
    updateAvailable: 'تحديث',
    updatesAvailable: (count: number) => `التحديثات · ${count}`,
    alphabetical: 'الاسم',
    sortBy: 'ترتيب حسب',
    seeAll: 'عرض الكل',
    related: 'عناصر مشابهة',
    tags: 'الوسوم',
    screenshots: 'لقطات الشاشة',
    listView: 'عرض القائمة',
    cardView: 'عرض البطاقات',
    installTitle: (name: string) => `تثبيت «${name}»؟`,
    installDescription: 'ستتوفر هذه المهارة في الجلسات الجديدة. ثبّت من المصادر التي تثق بها فقط.',
    installTo: 'التثبيت في',
    thisComputer: 'هذا الكمبيوتر',
    installing: 'جارٍ التثبيت…',
    installComplete: (name: string) => `تم تثبيت «${name}»`,
    destinationChanged: 'تغيرت وجهة التثبيت. أغلق هذا الحوار وافتح رابط التثبيت مجددًا.',
    install: 'تثبيت',
    installed: 'المثبتة',
    searchSkills: 'البحث في المهارات',
    searchPlugins: 'البحث في الإضافات',
    allSources: 'كل المصادر',
    allCategories: 'كل الفئات',
    about: 'نبذة',
    author: 'المؤلف',
    source: 'المصدر',
    category: 'الفئة',
    version: 'الإصدار',
    platforms: 'المنصات',
    requires: 'المتطلبات',
    tools: 'الأدوات',
    hooks: 'الخطافات',
    middleware: 'البرمجيات الوسيطة',
    commands: 'الأوامر',
    license: 'الترخيص',
    addedDate: 'تاريخ الإضافة',
    updatedDate: 'تاريخ التحديث',
    repository: 'المستودع',
    documentation: 'التوثيق',
    noResults: 'لا توجد نتائج مطابقة',
    tryAnother: 'جرّب بحثًا آخر أو امسح عوامل التصفية.',
    clearFilters: 'مسح عوامل التصفية',
    filters: 'عوامل التصفية',
    loadFailed: 'تعذر تحميل الكتالوج',
    retry: 'حاول مرة أخرى',
    more: 'عرض المزيد',
    pinned: 'التزام تمت مراجعته',
    snapshotHint: 'من كتالوج Hermes. لا يتصل التصفح بمستودعات المصدر مطلقًا.',
    installHint: 'راجع المصدر قبل التثبيت. تسري التغييرات على الجلسات الجديدة.',
    results: (count: number) => `النتائج: ${count.toLocaleString('ar')}`,
    back: 'العودة إلى النتائج'
  },
  connectors: {
    directory: {
      suggested: 'مقترحة',
      allApps: 'كل التطبيقات',
      receiptConnected: apps => `متصلة: ${apps}`,
      receiptNone: 'لم يتم ربط تطبيقات جديدة',
      receiptTimedOut: 'أُغلقت بعد 10 دقائق',
      finishInBrowser: 'أكمل في المتصفح',
      signInFailed: 'تعذّر الاتصال. انقر لإعادة المحاولة'
    }
  },
  sharedMetrics: arCommon.sharedMetrics,
  inbox: arInbox,
  firstRun: arFirstRun,
  externalOpenFailed: arChrome.externalOpenFailed,
  sessionImport: arConnectors.sessionImport,
  sendDiagnostics: arDiagnostics.sendDiagnostics,
  common: arCommon.common,
  fileMenu: arChrome.fileMenu,
  boot: arBoot.boot,
  notifications: arDiagnostics.notifications,
  remoteDisplayBanner: arBoot.remoteDisplayBanner,
  butterbar: arBoot.butterbar,
  promptNotices: arBoot.promptNotices,
  keepAwakeOffer: arBoot.keepAwakeOffer,
  titlebar: arChrome.titlebar,
  keybinds: arChrome.keybinds,
  language: arSettings.language,
  settings: arSettings.settings,
  skills: arCapabilities.skills,
  agents: arCapabilities.agents,
  commandCenter: arCommandCenter.commandCenter,
  messaging: { ...arCommandCenter.messaging, directory: messagingDirectory['ar'], qrSetup: messagingOnboarding['ar'] },
  profiles: arCommandCenter.profiles,
  modelAssignment: arSettings.modelAssignment,
  cron: arCommandCenter.cron,
  artifacts: arArtifacts.artifacts,
  artifactCard: arArtifacts.artifactCard,
  artifactPreview: arArtifacts.artifactPreview,
  sidebar: arChrome.sidebar,
  composer: {
    ...arChat.composer,
    redirect: 'إعادة توجيه التشغيل الحالي',
    pauseTask: 'إيقاف المهمة مؤقتًا',
    pausingTask: 'جارٍ إيقاف المهمة مؤقتًا…',
    continuingTask: 'جارٍ متابعة المهمة…',
    queueLostNote: 'فُقد الدور أثناء إعادة التشغيل',
    restoreImageDraft: 'استعادة مسودة الصورة',
    queueCancelFailed: 'تعذّر إزالة الدور المنتظر',
    queueLostDiscard: 'تجاهل',
    queueLostDiscardTip: 'أعادت البوابة التشغيل أثناء هذا الدور ولا يمكن إكماله. تجاهله لتستمر الأدوار المنتظرة خلفه.'
  },
  statusStack: arChat.statusStack,
  updates: arBoot.updates,
  install: arBoot.install,
  onboarding: arBoot.onboarding,
  modelPicker: arSettings.modelPicker,
  modelVisibility: arSettings.modelVisibility,
  shell: arChrome.shell,
  rightSidebar: arChrome.rightSidebar,
  preview: arArtifacts.preview,
  interfaceMode: arSettings.interfaceMode,
  zones: arChrome.zones,
  contextMenu: arChrome.contextMenu,
  assistant: arAssistant.assistant,
  prompts: arChat.prompts,
  desktop: arChat.desktop,
  errors: arDiagnostics.errors,
  tips: arChat.tips,
  ui: arCommon.ui,
  freeTier: {
    offer: {
      heading: 'واصل مع Hermes',
      body: 'أنت تستخدم الحصة المجانية. إذا واصلت استخدام Hermes فستبدأ بمواجهة حدود الاستخدام. سجّل الدخول بحساب Nous مجاني للحصول على حصة أكبر.',
      signIn: 'تسجيل الدخول',
      notNow: 'ليس الآن'
    }
  },
  summary: {
    description: 'تُجمع هنا المخرجات والمهام والأنشطة من هذه المحادثة.',
    agents: { history: count => `المهام الفرعية السابقة (${count})` },
    plan: { history: count => `الخطة المسجلة (${count})` },
    currentSession: 'المحادثة الحالية',
    outputs: { none: 'لم تُنشئ هذه المحادثة أي ملفات بعد.' }
  }
} satisfies TranslationOverrides

export const arOverrides = mergeTranslations<typeof arBaseOverrides & TranslationOverrides>(
  arBaseOverrides,
  runtimeFeatureCopy['ar']
)

export const ar = defineLocale(arOverrides)
