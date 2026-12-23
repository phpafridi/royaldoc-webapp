/**
 * Terms, privacy notice and health-data consent shown in the app before first use.
 * DRAFT wording — have it reviewed by your lawyer / DHA compliance officer before go-live.
 * Bump CONSENT_VERSION whenever the text changes: every patient is asked to accept again.
 */
export const CONSENT_VERSION = "2026-12-17"; // added: exact home map pin, clinician location, profile photos

type Section = { title: string; body: string };
type Legal = { title: string; intro: string; sections: Section[]; accept: string };

export const LEGAL: Record<"en" | "ar", Legal> = {
  en: {
    title: "Your privacy and consent",
    intro: "Before you book, please read how The Royal Doctor looks after you and your family's health information.",
    sections: [
      { title: "What we collect", body: "Your name, mobile number, addresses, the family members you add, and the medical information created during visits: vitals, diagnosis, prescriptions, lab results, invoices and payments. Clinicians' locations are shared with you only while they are on the way to you." },
      { title: "Location", body: "Your saved addresses include an exact map pin so the nearest clinician can be sent and find your door. We read your phone's location only when you tap “Use my location”. Clinicians share their location while on duty so dispatch and the patient they are visiting can follow them; it stops when they go off duty." },
      { title: "Photos", body: "A profile picture is optional. It is stored privately and shown only to the clinicians visiting you and our staff, so they can recognise you at the door. You can remove it at any time." },
      { title: "How we use it", body: "To arrange and deliver home visits, to let our DHA-licensed doctors, nurses and partner laboratory provide care, to bill you or your insurer, to send reminders you switch on, and to meet our legal duties. We never sell your data or use it for advertising." },
      { title: "Who can see it", body: "Only the clinicians caring for you, our dispatch, laboratory and finance staff on a need-to-know basis, your insurer when you ask us to claim, and authorities where UAE law requires it. Every view and change of a medical record is logged." },
      { title: "Where it is stored", body: "Health data is stored and processed inside the United Arab Emirates, encrypted in transit and at rest, in line with Federal Law No. 2 of 2019 on the use of ICT in health fields and DHA standards." },
      { title: "How long we keep it", body: "Medical records are kept for at least 25 years after the last visit, as UAE law requires. If you delete your account we remove your login and personal contact details; the medical record itself is retained for that legal period." },
      { title: "Family members", body: "When you book for a family member you confirm you are allowed to share their information with us. Adults can link their own phone to see their records and receive their own medicine alarms." },
      { title: "Your rights", body: "You can see your records in the app, ask us to correct them, download invoices, and delete your account at any time from Family › Account. Contact info@theroyaldoctor.com with any privacy question." },
    ],
    accept: "I have read the terms and privacy notice and I consent to The Royal Doctor processing my and my family's health information to provide care.",
  },
  ar: {
    title: "خصوصيتك وموافقتك",
    intro: "قبل الحجز، يرجى الاطلاع على كيفية حفاظ رويال دكتور على معلوماتك الصحية ومعلومات عائلتك.",
    sections: [
      { title: "ما الذي نجمعه", body: "اسمك ورقم هاتفك وعناوينك وأفراد العائلة الذين تضيفهم، والمعلومات الطبية الناتجة عن الزيارات: العلامات الحيوية والتشخيص والوصفات الطبية ونتائج المختبر والفواتير والمدفوعات. يتم مشاركة موقع الطبيب معك فقط أثناء توجهه إليك." },
      { title: "الموقع", body: "تتضمن عناوينك المحفوظة دبوسًا دقيقًا على الخريطة ليتم إرسال أقرب طبيب أو ممرض والوصول إلى بابك. نقرأ موقع هاتفك فقط عندما تضغط «استخدم موقعي». يشارك الأطباء والممرضون موقعهم أثناء المناوبة ليتابعهم فريق التنسيق والمريض الذي يزورونه، ويتوقف ذلك عند انتهاء المناوبة." },
      { title: "الصور", body: "صورة الملف الشخصي اختيارية. تُخزّن بشكل خاص ولا يراها إلا الأطباء والممرضون الذين يزورونك وموظفونا، ليتعرفوا عليك عند الباب. يمكنك إزالتها في أي وقت." },
      { title: "كيف نستخدمها", body: "لترتيب الزيارات المنزلية وتقديمها، ولتمكين أطبائنا وممرضينا المرخّصين من هيئة الصحة بدبي والمختبر الشريك من تقديم الرعاية، ولإصدار الفواتير لك أو لشركة التأمين، ولإرسال التذكيرات التي تفعّلها، وللوفاء بالتزاماتنا القانونية. لا نبيع بياناتك ولا نستخدمها للإعلانات أبداً." },
      { title: "من يمكنه الاطلاع عليها", body: "الأطباء الذين يقدمون لك الرعاية فقط، وموظفو التنسيق والمختبر والمالية عند الحاجة، وشركة التأمين عندما تطلب منا تقديم مطالبة، والجهات الرسمية عندما يقتضي القانون الإماراتي ذلك. يتم تسجيل كل اطلاع أو تعديل على السجل الطبي." },
      { title: "أين يتم تخزينها", body: "يتم تخزين البيانات الصحية ومعالجتها داخل دولة الإمارات العربية المتحدة، مع تشفيرها أثناء النقل والتخزين، وفقاً للقانون الاتحادي رقم 2 لسنة 2019 بشأن استخدام تقنية المعلومات والاتصالات في المجالات الصحية ومعايير هيئة الصحة بدبي." },
      { title: "مدة الاحتفاظ بها", body: "يتم الاحتفاظ بالسجلات الطبية لمدة لا تقل عن 25 عاماً من آخر زيارة كما يقتضي القانون. عند حذف حسابك نزيل بيانات الدخول ومعلومات الاتصال الشخصية، ويبقى السجل الطبي محفوظاً للمدة القانونية." },
      { title: "أفراد العائلة", body: "عند الحجز لأحد أفراد العائلة فإنك تؤكد أنه يحق لك مشاركة معلوماته معنا. يمكن للبالغين ربط هواتفهم للاطلاع على سجلاتهم واستلام تذكيرات الأدوية الخاصة بهم." },
      { title: "حقوقك", body: "يمكنك الاطلاع على سجلاتك في التطبيق وطلب تصحيحها وتنزيل الفواتير وحذف حسابك في أي وقت من العائلة › الحساب. للتواصل بشأن الخصوصية: info@theroyaldoctor.com" },
    ],
    accept: "لقد قرأت الشروط وإشعار الخصوصية وأوافق على معالجة رويال دكتور لمعلوماتي الصحية ومعلومات عائلتي لتقديم الرعاية.",
  },
};
