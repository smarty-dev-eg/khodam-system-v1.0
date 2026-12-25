/**
 * firebase 11.10 بيعلن في package.json إن أنواع firestore في
 * `firestore/dist/firestore/index.d.ts`، والملف ده مش موجود في الحزمة،
 * فـ TypeScript بيقول «مفيش تعريف» ويحوّل كل حاجة لـ any — وده كان بيخلي
 * فحص الأنواع يعدّي على أخطاء حقيقية. التعريف ده بيرجّع الأنواع الحقيقية
 * من @firebase/firestore اللي جوه الحزمة.
 */
declare module 'firebase/firestore' {
  export * from '@firebase/firestore';
}
