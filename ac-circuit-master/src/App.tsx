import { useEffect, useState } from 'react';
import { Toolbar } from './components/Toolbar';
import { Palette } from './components/Palette';
import { Canvas } from './components/Canvas';
import { Inspector } from './components/Inspector';
import { ResultsPanel } from './components/ResultsPanel';
import { PhasorDiagram } from './components/PhasorDiagram';
import { Waveforms } from './components/Waveforms';
import { BodePlot } from './components/BodePlot';
import { ProblemSolver } from './components/ProblemSolver';
import { AiSolver } from './components/AiSolver';
import { MathReview } from './components/MathReview';
import { Calculator } from './components/Calculator';
import { ReversePractice } from './components/ReversePractice';
import { Basics } from './components/Basics';
import { ChapterPractice } from './components/ChapterPractice';
import { TextToCircuit } from './components/TextToCircuit';
import { useCircuitStore } from './store/circuitStore';

type View =
  | 'basics'
  | 'simulator'
  | 'problems'
  | 'text2circuit'
  | 'chapters'
  | 'ai'
  | 'math'
  | 'calc'
  | 'reverse';

const TABS: { id: View; label: string }[] = [
  { id: 'basics', label: '기초 개념' },
  { id: 'simulator', label: '회로 시뮬레이터' },
  { id: 'problems', label: '문제 연습' },
  { id: 'text2circuit', label: '문제 → 회로도' },
  { id: 'chapters', label: '목차별 문제' },
  { id: 'ai', label: 'AI 문제풀이' },
  { id: 'math', label: '수학 기초' },
  { id: 'calc', label: '공식 계산기' },
  { id: 'reverse', label: '역해석 연습' },
];

function SimulatorView() {
  return (
    <div className="sim-view">
      <Toolbar />
      <div className="workspace">
        <Palette />
        <Canvas />
        <div className="panel right">
          <Inspector />
          <ResultsPanel />
        </div>
      </div>
      <div className="viz">
        <PhasorDiagram />
        <Waveforms />
        <BodePlot />
      </div>
    </div>
  );
}

export function App() {
  const [view, setView] = useState<View>('basics');
  const loadExample = useCircuitStore((s) => s.loadExample);
  const hasComponents = useCircuitStore((s) => s.circuit.components.length > 0);

  // 첫 실행 시 예제 하나 로드
  useEffect(() => {
    if (!hasComponents) loadExample('rc-lowpass');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 용어 팝업의 "관련 화면에서 해보기" → 해당 탭으로 이동
  useEffect(() => {
    function onGoto(e: Event) {
      const v = (e as CustomEvent).detail as View;
      if (TABS.some((t) => t.id === v)) setView(v);
    }
    window.addEventListener('acm:goto', onGoto);
    return () => window.removeEventListener('acm:goto', onGoto);
  }, []);

  return (
    <div className="app">
      <nav className="tabnav">
        <span className="tabnav-brand">AC Circuit Master</span>
        {TABS.map((t) => (
          <button
            key={t.id}
            className={view === t.id ? 'active' : ''}
            onClick={() => setView(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {view === 'basics' && (
        <div className="view-scroll">
          <Basics onGoto={(v) => setView(v as View)} />
        </div>
      )}
      {view === 'simulator' && <SimulatorView />}
      {view === 'problems' && (
        <div className="view-scroll">
          <ProblemSolver />
        </div>
      )}
      {view === 'text2circuit' && (
        <div className="view-scroll">
          <TextToCircuit />
        </div>
      )}
      {view === 'chapters' && (
        <div className="view-scroll">
          <ChapterPractice />
        </div>
      )}
      {view === 'ai' && (
        <div className="view-scroll">
          <AiSolver />
        </div>
      )}
      {view === 'math' && (
        <div className="view-scroll">
          <MathReview />
        </div>
      )}
      {view === 'calc' && (
        <div className="view-scroll">
          <Calculator />
        </div>
      )}
      {view === 'reverse' && (
        <div className="view-scroll">
          <ReversePractice />
        </div>
      )}
    </div>
  );
}
