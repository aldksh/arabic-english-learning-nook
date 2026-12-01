import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useI18n } from '@/lib/i18n';
import type { Question } from '@/lib/types';

export function QuestionInput({ question, value, onChange, disabled = false }: {
  question: Question; value: string; onChange: (value: string) => void; disabled?: boolean;
}) {
  const { t } = useI18n();
  const options = question.type === 'tf' ? ['True', 'False'] : question.options;
  return <div className="grid gap-3">
    <h2 className="whitespace-pre-wrap break-words text-lg font-extrabold leading-relaxed" dir="auto">{question.question}</h2>
    {options?.length ? <div className="grid gap-2">{options.map((option, i) => <Button
      key={`${i}-${option}`} type="button" variant={value === option ? 'glow' : 'outline'}
      className="h-auto min-h-12 w-full justify-start whitespace-normal py-3 text-start font-bold"
      disabled={disabled} aria-pressed={value === option} onClick={() => onChange(option)}>
      <span className="grid size-6 shrink-0 place-items-center rounded-full border border-current text-xs">{i + 1}</span>
      <span dir="auto" className="min-w-0 break-words">{question.type === 'tf' ? t(option === 'True' ? 'trueLabel' : 'falseLabel') : option}</span>
    </Button>)}</div> : <Textarea aria-label={t('typeAnswer')} placeholder={t('typeAnswer')}
      value={value} onChange={e => onChange(e.target.value)} disabled={disabled} dir="auto" className={question.type === 'essay' ? 'min-h-56 bg-card' : 'min-h-28 bg-card'} />}
  </div>;
}
