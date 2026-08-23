import { useEffect, useRef } from 'react'
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { python } from '@codemirror/lang-python'
import { sql } from '@codemirror/lang-sql'
import { HighlightStyle, bracketMatching, indentUnit, syntaxHighlighting } from '@codemirror/language'
import { Compartment, EditorState } from '@codemirror/state'
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder as placeholderExt,
} from '@codemirror/view'
import { tags } from '@lezer/highlight'
import type { CodeLanguage } from '@/types/course'

// Редактор намеренно тёмный во всех темах — как и блоки кода (CodeBlock):
// цвета совпадают с Prism-палитрой из index.css, чтобы «прочитать» и
// «написать» код выглядели одинаково
const COLORS = {
  bg: '#0A0A0A',
  fg: '#d8dee9',
  gutter: '#5c6672',
  selection: 'rgba(26, 92, 255, 0.25)',
  activeLine: 'rgba(255, 255, 255, 0.03)',
  cursor: '#1A5CFF',
}

const highlightStyle = HighlightStyle.define([
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: '#5c6672', fontStyle: 'italic' },
  { tag: [tags.keyword, tags.controlKeyword, tags.moduleKeyword], color: '#7aa2ff' },
  { tag: [tags.string, tags.special(tags.string)], color: '#7ed99a' },
  { tag: [tags.number, tags.bool, tags.null], color: '#f0a86c' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: '#e8c477' },
  { tag: [tags.className, tags.typeName, tags.standard(tags.variableName)], color: '#63d3e0' },
  { tag: [tags.propertyName, tags.attributeName], color: '#d8a6f0' },
  { tag: [tags.operator, tags.punctuation, tags.separator], color: '#9aa4b2' },
  { tag: [tags.definition(tags.variableName)], color: '#d8dee9' },
])

const editorTheme = EditorView.theme(
  {
    '&': {
      backgroundColor: COLORS.bg,
      color: COLORS.fg,
      fontSize: '13px',
      height: 'var(--editor-h, auto)',
    },
    '&.cm-focused': { outline: 'none' },
    '.cm-content': { fontFamily: 'var(--font-mono)', padding: '12px 0' },
    '.cm-gutters': { backgroundColor: COLORS.bg, color: COLORS.gutter, border: 'none' },
    '.cm-activeLine': { backgroundColor: COLORS.activeLine },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: '#8A8A8A' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: COLORS.cursor, borderLeftWidth: '2px' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: COLORS.selection,
    },
    '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
      backgroundColor: 'rgba(26, 92, 255, 0.25)',
      color: 'inherit',
    },
    '.cm-placeholder': { color: '#4a4a4a' },
    // Просторное поле ввода: под задачу удобнее большой редактор, но он не
    // должен вытеснять условие с экрана. Размеры — через переменные, чтобы
    // полноэкранный режим мог отдать редактору всю доступную высоту
    '.cm-scroller': {
      overflow: 'auto',
      minHeight: 'var(--editor-min-h, 320px)',
      maxHeight: 'var(--editor-max-h, 60vh)',
      lineHeight: '1.6',
    },
  },
  { dark: true },
)

function languageExtension(language: CodeLanguage) {
  if (language === 'python') return [python()]
  if (language === 'sql') return [sql()]
  return [] // для bash/yaml/docker подсветки в редакторе нет — только базовое редактирование
}

interface CodeEditorProps {
  value: string
  onChange: (value: string) => void
  language: CodeLanguage
  /** Ctrl/Cmd+Enter — запустить код, не отрывая рук от клавиатуры */
  onRun?: () => void
  placeholder?: string
  /** Классы обёртки: ими задаются переменные высоты в полноэкранном режиме */
  className?: string
}

export default function CodeEditor({
  value,
  onChange,
  language,
  onRun,
  placeholder,
  className = '',
}: CodeEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  // Колбэки держим в ref: их пересоздание не должно пересобирать редактор
  // (иначе слетали бы курсор и история undo)
  const onChangeRef = useRef(onChange)
  const onRunRef = useRef(onRun)
  // Обновляем после каждого рендера: расширения CodeMirror создаются один раз
  // и должны видеть свежие колбэки, не пересобирая редактор
  useEffect(() => {
    onChangeRef.current = onChange
    onRunRef.current = onRun
  })

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const languageCompartment = new Compartment()
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLine(),
          highlightActiveLineGutter(),
          history(),
          bracketMatching(),
          closeBrackets(),
          indentUnit.of('    '), // 4 пробела — PEP 8
          EditorState.tabSize.of(4),
          syntaxHighlighting(highlightStyle),
          languageCompartment.of(languageExtension(language)),
          keymap.of([
            {
              key: 'Mod-Enter',
              run: () => {
                onRunRef.current?.()
                return true
              },
            },
            ...closeBracketsKeymap,
            ...defaultKeymap,
            ...historyKeymap,
            indentWithTab,
          ]),
          ...(placeholder ? [placeholderExt(placeholder)] : []),
          editorTheme,
          EditorView.updateListener.of((update) => {
            if (update.docChanged) onChangeRef.current(update.state.doc.toString())
          }),
        ],
      }),
    })
    viewRef.current = view

    return () => {
      view.destroy()
      viewRef.current = null
    }
    // Редактор создаётся один раз: value синхронизируется отдельным эффектом ниже
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language])

  // Внешняя смена значения (кнопки «Сбросить» и «Вставить решение»):
  // переписываем документ, только если он реально отличается
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const current = view.state.doc.toString()
    if (current === value) return
    view.dispatch({ changes: { from: 0, to: current.length, insert: value } })
  }, [value])

  return (
    <div
      className={`overflow-hidden rounded-lg border border-[#1A1A1A] bg-[#0A0A0A] ${className}`}
    >
      <div ref={hostRef} className="h-full" />
    </div>
  )
}
