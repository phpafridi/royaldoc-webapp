/**
 * Public privacy notice (theroyaldoctor.com/privacy). Plain language, English + Arabic.
 * DRAFT — have it reviewed by your lawyer / DHA compliance officer before go-live, and keep it in step
 * with server/legal.ts (the consent shown in the app).
 */
export type Block = { h: string; p?: string[]; list?: [string, string][] };
export type Notice = { title: string; updated: string; intro: string; blocks: Block[]; contact: string };

export const PRIVACY: Record<"en" | "ar", Notice> = {
  en: {
    title: "Privacy notice",
    updated: "Last updated 17 December 2026",
    intro:
      "The Royal Doctor Home Healthcare sends DHA-licensed doctors, nurses and therapists to homes, hotels and offices in Dubai. To do that safely we need some personal and health information. This page explains, in plain words, what we collect, why, who can see it, how we protect it and what you can do about it.",
    blocks: [
      {
        h: "What we collect",
        list: [
          ["Your account", "Name, username, mobile number, optional email, date of birth, gender, preferred language. Your password is never stored — only a one-way scrambled version of it (bcrypt)."],
          ["Your health profile", "Conditions, allergies, emergency contact and insurance details you add, for you and for family members you book for."],
          ["Visit records", "Symptoms you describe, vital signs, diagnosis, the clinician's notes, prescriptions, lab tests and results, and medicine doses you mark as taken."],
          ["Addresses and map pins", "Each address you save includes an exact map location (latitude and longitude) so the nearest clinician can be sent and can find your door. Optional directions such as flat number or gate code."],
          ["Your phone's location", "Read only when you tap “Use my location” while adding an address. We do not track patients."],
          ["Clinicians' location", "Doctors and nurses share their location when they sign in and while they are on duty, so dispatch can send the nearest one and patients can follow the clinician who is on the way. Location is read only while the Royal Doctor app is open on their screen — never in the background or when the phone is locked — and stops when they go off duty."],
          ["Profile picture (optional)", "If you add one it is stored privately and shown only to the clinician visiting you and our staff."],
          ["Payments and insurance", "Invoices, what was paid and how (card, Apple Pay, cash or insurance), refunds, and insurance claims with your insurer and member number. Card numbers are handled by the payment provider — we never see or store them."],
          ["Messages", "Your chats with our team in the app."],
          ["Security and technical data", "Sign-in attempts (time, username and network address) to stop password guessing, an audit log of who opened or changed records, app error reports, and your phone's notification token if you allow notifications."],
        ],
      },
      {
        h: "Why we use it",
        list: [
          ["To give you care", "Arranging visits, sending the right clinician, treating you safely, prescriptions, lab tests and follow-up."],
          ["To bill you or your insurer", "Tax invoices and, when you choose insurance, a claim with the visit details your insurer needs."],
          ["To keep you informed", "Visit updates, results, medicine reminders you switch on, and replies to your messages."],
          ["To keep accounts safe", "Limiting repeated wrong passwords, spotting misuse, and keeping records of access as UAE health law requires."],
          ["To meet the law", "Medical record keeping and requests from health authorities where the law requires it."],
        ],
        p: ["We do not sell your information and we do not use it for advertising."],
      },
      {
        h: "Who can see it",
        list: [
          ["Your clinicians", "Only the doctor, nurse or therapist assigned to your visit. A clinician who has treated you can see your past visits with us so they can care for you safely (continuity of care); every time they open your history it is recorded."],
          ["Our team", "Dispatch, laboratory and finance staff see what they need for their job. Every access is logged."],
          ["Our partner laboratory", "Your name, date of birth, gender and the tests ordered, to run your samples."],
          ["Your insurer", "Only when you choose to pay with insurance: the claim and the visit details on it."],
          ["Family on your account", "The person who booked for you can see the visits, bills and results they booked. Adults can link their own phone to receive their own reminders."],
          ["Authorities", "Only where UAE law requires (for example the Dubai Health Authority)."],
        ],
      },
      {
        h: "How we protect it",
        list: [
          ["Stored in the UAE", "Health data is stored and processed inside the United Arab Emirates, in line with Federal Law No. 2 of 2019 on ICT in health fields."],
          ["Encrypted", "All connections use HTTPS; stored secrets (such as email passwords) are encrypted; passwords are scrambled with bcrypt and never stored in readable form."],
          ["Sign-in protection", "After 5 wrong passwords an account is locked for 15 minutes (1 hour after 10 in a day), and networks that try many accounts are blocked. Changing or resetting your password signs out every other device. The web control centre is protected against cross-site request forgery and clickjacking."],
          ["Private files", "Profile pictures, invoices and claim PDFs are never public: they open only for signed-in users or through links that expire (10 minutes for documents)."],
          ["Least access", "Staff accounts have roles (admin, dispatch, finance, lab) and only see what their role needs."],
        ],
      },
      {
        h: "How long we keep it",
        p: [
          "Medical records are kept for at least 25 years after your last visit, as UAE law requires.",
          "Sign-in attempt records are kept for 30 days. Chat messages, invoices and claims are kept with your medical record.",
          "If you delete your account, your login, contact details and profile picture are removed straight away; the medical record of past visits is kept for the legal period and then deleted.",
        ],
      },
      {
        h: "Your choices and rights",
        list: [
          ["See your records", "Visits, prescriptions, results and invoices are in the app at any time. Download invoices and claim PDFs from each bill."],
          ["Correct them", "Edit your profile and addresses in the app (Family › Account), or ask us to correct a record."],
          ["Location", "You can refuse location access and move the map pin by hand instead."],
          ["Photo and reminders", "Add or remove your profile picture, and switch medicine reminders on or off, at any time."],
          ["Delete your account", "In the app: Family › Account › Delete account."],
          ["Ask us", "Write to the contact below for a copy of your information or with any privacy question."],
        ],
      },
      {
        h: "Children and family members",
        p: [
          "Account holders must be 18 or older. When you add a child or another family member and book for them, you confirm you are allowed to share their information with us.",
        ],
      },
      {
        h: "Changes to this notice",
        p: ["If we change how we use your information we update this page and ask you to accept the new version in the app before your next booking."],
      },
    ],
    contact: "Questions about privacy: write to info@theroyaldoctor.com or call +971 56 534 3400.",
  },
  ar: {
    title: "إشعار الخصوصية",
    updated: "آخر تحديث 17 ديسمبر 2026",
    intro:
      "ترسل رويال دكتور للرعاية الصحية المنزلية أطباء وممرضين ومعالجين مرخّصين من هيئة الصحة بدبي إلى المنازل والفنادق والمكاتب في دبي. ولتقديم ذلك بأمان نحتاج إلى بعض المعلومات الشخصية والصحية. توضح هذه الصفحة بلغة بسيطة ما نجمعه ولماذا ومن يطّلع عليه وكيف نحميه وما يمكنك فعله.",
    blocks: [
      {
        h: "ما الذي نجمعه",
        list: [
          ["حسابك", "الاسم واسم المستخدم ورقم الهاتف والبريد الإلكتروني (اختياري) وتاريخ الميلاد والجنس واللغة. لا نخزّن كلمة المرور أبدًا، بل نسخة مشفّرة باتجاه واحد منها (bcrypt)."],
          ["ملفك الصحي", "الأمراض والحساسية وجهة الاتصال للطوارئ وبيانات التأمين التي تضيفها لك ولأفراد عائلتك."],
          ["سجلات الزيارات", "الأعراض التي تصفها والعلامات الحيوية والتشخيص وملاحظات الطبيب والوصفات والتحاليل ونتائجها والجرعات التي تسجّل أخذها."],
          ["العناوين ودبابيس الخريطة", "يتضمن كل عنوان تحفظه موقعًا دقيقًا على الخريطة ليتم إرسال أقرب طبيب أو ممرض والوصول إلى بابك، مع إرشادات اختيارية مثل رقم الشقة أو رمز البوابة."],
          ["موقع هاتفك", "نقرأه فقط عندما تضغط «استخدم موقعي» أثناء إضافة عنوان. لا نتتبّع المرضى."],
          ["موقع الأطباء والممرضين", "يشارك الأطباء والممرضون موقعهم عند تسجيل الدخول وأثناء المناوبة ليرسل فريق التنسيق الأقرب، ويتابع المريض الطبيب القادم إليه. يُقرأ الموقع فقط أثناء فتح تطبيق رويال دكتور على الشاشة — وليس في الخلفية أو عند قفل الهاتف — ويتوقف عند انتهاء المناوبة."],
          ["صورة الملف الشخصي (اختيارية)", "تُخزّن بشكل خاص ولا يراها إلا الطبيب الذي يزورك وموظفونا."],
          ["المدفوعات والتأمين", "الفواتير وطريقة الدفع (بطاقة أو Apple Pay أو نقدًا أو تأمين) والمبالغ المستردة ومطالبات التأمين مع اسم شركة التأمين ورقم العضوية. أرقام البطاقات يتعامل معها مزوّد الدفع ولا نراها أو نخزّنها."],
          ["الرسائل", "محادثاتك مع فريقنا داخل التطبيق."],
          ["بيانات الأمان والبيانات التقنية", "محاولات تسجيل الدخول (الوقت واسم المستخدم وعنوان الشبكة) لمنع تخمين كلمات المرور، وسجل تدقيق بمن فتح السجلات أو عدّلها، وتقارير أعطال التطبيق، ورمز الإشعارات إذا سمحت بها."],
        ],
      },
      {
        h: "لماذا نستخدمها",
        list: [
          ["لتقديم الرعاية", "ترتيب الزيارات وإرسال الطبيب المناسب وعلاجك بأمان والوصفات والتحاليل والمتابعة."],
          ["لإصدار الفواتير لك أو لشركة التأمين", "فواتير ضريبية، وعند اختيار التأمين مطالبة بتفاصيل الزيارة التي تحتاجها شركة التأمين."],
          ["لإبقائك على اطلاع", "تحديثات الزيارة والنتائج وتذكيرات الدواء التي تفعّلها والرد على رسائلك."],
          ["لحماية الحسابات", "الحد من كلمات المرور الخاطئة المتكررة واكتشاف إساءة الاستخدام والاحتفاظ بسجلات الوصول كما يقتضي القانون."],
          ["للالتزام بالقانون", "حفظ السجلات الطبية والاستجابة لطلبات الجهات الصحية عندما يقتضي القانون ذلك."],
        ],
        p: ["لا نبيع معلوماتك ولا نستخدمها للإعلانات."],
      },
      {
        h: "من يمكنه الاطلاع عليها",
        list: [
          ["أطباؤك", "الطبيب أو الممرض أو المعالج المكلّف بزيارتك فقط. يمكن للطبيب الذي عالجك الاطلاع على زياراتك السابقة لدينا لرعايتك بأمان، ويُسجَّل كل اطلاع."],
          ["فريقنا", "موظفو التنسيق والمختبر والمالية يرون ما يحتاجونه لعملهم فقط، ويُسجَّل كل وصول."],
          ["المختبر الشريك", "اسمك وتاريخ ميلادك وجنسك والتحاليل المطلوبة لتحليل العينات."],
          ["شركة التأمين", "فقط عند اختيارك الدفع بالتأمين: المطالبة وتفاصيل الزيارة الواردة فيها."],
          ["العائلة على حسابك", "يستطيع من حجز لك رؤية الزيارات والفواتير والنتائج التي حجزها. يمكن للبالغين ربط هواتفهم لتلقي تذكيراتهم الخاصة."],
          ["الجهات الرسمية", "فقط عندما يقتضي القانون الإماراتي ذلك (مثل هيئة الصحة بدبي)."],
        ],
      },
      {
        h: "كيف نحميها",
        list: [
          ["داخل الإمارات", "تُخزّن البيانات الصحية وتُعالج داخل دولة الإمارات وفق القانون الاتحادي رقم 2 لسنة 2019 بشأن استخدام تقنية المعلومات في المجالات الصحية."],
          ["التشفير", "جميع الاتصالات عبر HTTPS، والأسرار المخزّنة مشفّرة، وكلمات المرور مشفّرة بـ bcrypt ولا تُخزّن بشكل مقروء."],
          ["حماية تسجيل الدخول", "بعد 5 كلمات مرور خاطئة يُقفل الحساب 15 دقيقة (وساعة بعد 10 محاولات في اليوم)، وتُحظر الشبكات التي تجرّب حسابات كثيرة. تغيير كلمة المرور أو إعادة تعيينها يسجّل الخروج من جميع الأجهزة الأخرى. مركز التحكم على الويب محمي من تزوير الطلبات عبر المواقع (CSRF) ومن الاستدراج بالنقر."],
          ["ملفات خاصة", "صور الملف الشخصي والفواتير وملفات المطالبات ليست عامة: لا تُفتح إلا للمستخدمين المسجّلين أو عبر روابط تنتهي صلاحيتها (10 دقائق للمستندات)."],
          ["أقل صلاحية ممكنة", "لحسابات الموظفين أدوار (إدارة، تنسيق، مالية، مختبر) ولا يرى كل منهم إلا ما يحتاجه."],
        ],
      },
      {
        h: "مدة الاحتفاظ بها",
        p: [
          "تُحفظ السجلات الطبية 25 عامًا على الأقل بعد آخر زيارة كما يقتضي القانون الإماراتي.",
          "تُحفظ سجلات محاولات الدخول 30 يومًا. تُحفظ الرسائل والفواتير والمطالبات مع سجلك الطبي.",
          "عند حذف حسابك تُحذف بيانات الدخول والتواصل وصورة الملف فورًا، ويُحتفظ بالسجل الطبي للزيارات السابقة طوال المدة القانونية ثم يُحذف.",
        ],
      },
      {
        h: "خياراتك وحقوقك",
        list: [
          ["الاطلاع على سجلاتك", "الزيارات والوصفات والنتائج والفواتير متاحة في التطبيق في أي وقت، ويمكنك تنزيل الفواتير وملفات المطالبات من كل فاتورة."],
          ["تصحيحها", "عدّل ملفك وعناوينك في التطبيق (العائلة › الحساب) أو اطلب منا تصحيح أي سجل."],
          ["الموقع", "يمكنك رفض الوصول إلى الموقع وتحريك دبوس الخريطة يدويًا بدلاً من ذلك."],
          ["الصورة والتذكيرات", "أضف صورة الملف أو أزلها، وفعّل تذكيرات الدواء أو أوقفها، في أي وقت."],
          ["حذف حسابك", "من التطبيق: العائلة › الحساب › حذف الحساب."],
          ["تواصل معنا", "راسلنا على العنوان أدناه للحصول على نسخة من معلوماتك أو لأي سؤال عن الخصوصية."],
        ],
      },
      { h: "الأطفال وأفراد العائلة", p: ["يجب أن يكون صاحب الحساب في الثامنة عشرة أو أكبر. عند إضافة طفل أو فرد آخر من العائلة والحجز له، فإنك تؤكد أنه يحق لك مشاركة معلوماته معنا."] },
      { h: "التغييرات على هذا الإشعار", p: ["إذا غيّرنا طريقة استخدام معلوماتك نحدّث هذه الصفحة ونطلب منك قبول النسخة الجديدة في التطبيق قبل حجزك التالي."] },
    ],
    contact: "لأسئلة الخصوصية: راسلنا على info@theroyaldoctor.com أو اتصل على ‎+971 56 534 3400.",
  },
};
