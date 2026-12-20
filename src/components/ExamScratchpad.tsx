import { useEffect, useRef, useState } from 'react';
import { Eraser, Grid, Pencil, StickyNote, Trash2, Undo2, X } from 'lucide-react';

interface ExamScratchpadProps {
  dark: boolean;
  onClose: () => void;
}

interface Stroke {
  points: Array<{ x: number; y: number }>;
  color: string;
  size: number;
  isEraser: boolean;
}

export function ExamScratchpad({ dark, onClose }: ExamScratchpadProps) {
  const [tab, setTab] = useState<'draw' | 'notes'>('draw');
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const [color, setColor] = useState<string>(dark ? '#60A5FA' : '#1D4ED8');
  const [showGrid, setShowGrid] = useState(true);
  const [notes, setNotes] = useState('');
  const [strokes, setStrokes] = useState<Stroke[]>([]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const currentStrokeRef = useRef<Stroke | null>(null);

  useEffect(() => {
    setColor((prev) => {
      if (dark && prev === '#0F172A') return '#F8FAFC';
      if (!dark && prev === '#F8FAFC') return '#0F172A';
      return prev;
    });
  }, [dark]);

  const redraw = (allStrokes: Stroke[], activeStroke: Stroke | null = null) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const drawSingle = (stroke: Stroke) => {
      if (stroke.points.length < 2) return;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = stroke.size;
      if (stroke.isEraser) {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = 'rgba(0,0,0,1)';
      } else {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = stroke.color;
      }
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
      for (let i = 1; i < stroke.points.length; i += 1) {
        ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
      }
      ctx.stroke();
      ctx.restore();
    };

    allStrokes.forEach(drawSingle);
    if (activeStroke) drawSingle(activeStroke);
  };

  useEffect(() => {
    if (tab === 'draw') {
      redraw(strokes, null);
    }
  }, [strokes, tab]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getPoint(e);
    currentStrokeRef.current = {
      points: [pt, { x: pt.x + 0.1, y: pt.y + 0.1 }],
      color,
      size: tool === 'eraser' ? 18 : 2.5,
      isEraser: tool === 'eraser',
    };
    redraw(strokes, currentStrokeRef.current);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !currentStrokeRef.current) return;
    const pt = getPoint(e);
    currentStrokeRef.current.points.push(pt);
    redraw(strokes, currentStrokeRef.current);
  };

  const handlePointerUp = () => {
    if (!drawingRef.current || !currentStrokeRef.current) return;
    drawingRef.current = false;
    const finished = currentStrokeRef.current;
    currentStrokeRef.current = null;
    setStrokes((prev) => [...prev, finished]);
  };

  const handleUndo = () => {
    setStrokes((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    if (tab === 'draw') {
      setStrokes([]);
    } else {
      setNotes('');
    }
  };

  const paletteColors = dark
    ? ['#60A5FA', '#F8FAFC', '#34D399', '#FBBF24']
    : ['#1D4ED8', '#0F172A', '#059669', '#DC2626'];

  return (
    <div
      className={`fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-40 w-[min(340px,calc(100vw-2rem))] sm:w-[400px] rounded-xl border shadow-xl overflow-hidden pb-safe ${
        dark
          ? 'bg-slate-900 border-slate-700 text-slate-100'
          : 'bg-white border-slate-200 text-slate-900'
      }`}
    >
      {/* Header */}
      <div
        className={`px-3.5 py-2.5 border-b flex items-center justify-between gap-2 ${
          dark ? 'border-slate-800 bg-slate-950/70' : 'border-slate-100 bg-slate-50'
        }`}
      >
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab('draw')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
              tab === 'draw'
                ? 'bg-[#1D4ED8] text-white'
                : dark
                ? 'text-slate-400 hover:text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Pencil className="w-3 h-3" />
            Rough Sheet
          </button>
          <button
            type="button"
            onClick={() => setTab('notes')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
              tab === 'notes'
                ? 'bg-[#1D4ED8] text-white'
                : dark
                ? 'text-slate-400 hover:text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <StickyNote className="w-3 h-3" />
            Typed Notes
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-md hover:bg-slate-500/15 cursor-pointer"
          aria-label="Close scratchpad"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {tab === 'draw' ? (
        <div>
          {/* Toolbar */}
          <div
            className={`px-3 py-2 border-b flex items-center justify-between gap-2 ${
              dark ? 'border-slate-800 bg-slate-900' : 'border-slate-100 bg-white'
            }`}
          >
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTool('pen')}
                title="Pen"
                className={`p-1.5 rounded-md border cursor-pointer ${
                  tool === 'pen'
                    ? 'border-[#1D4ED8] bg-blue-500/15 text-[#1D4ED8]'
                    : dark
                    ? 'border-slate-700 text-slate-400'
                    : 'border-slate-200 text-slate-500'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setTool('eraser')}
                title="Eraser"
                className={`p-1.5 rounded-md border cursor-pointer ${
                  tool === 'eraser'
                    ? 'border-[#1D4ED8] bg-blue-500/15 text-[#1D4ED8]'
                    : dark
                    ? 'border-slate-700 text-slate-400'
                    : 'border-slate-200 text-slate-500'
                }`}
              >
                <Eraser className="w-3.5 h-3.5" />
              </button>

              <div className="flex items-center gap-1 pl-1">
                {paletteColors.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => {
                      setColor(hex);
                      setTool('pen');
                    }}
                    className={`w-4 h-4 rounded-full cursor-pointer transition-transform ${
                      color === hex && tool === 'pen' ? 'scale-125 ring-2 ring-[#1D4ED8]' : ''
                    }`}
                    style={{ backgroundColor: hex }}
                    aria-label={`Ink color ${hex}`}
                  />
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowGrid((g) => !g)}
                title="Toggle dot grid"
                className={`p-1.5 rounded-md border cursor-pointer ${
                  showGrid
                    ? 'border-[#1D4ED8] text-[#1D4ED8]'
                    : dark
                    ? 'border-slate-700 text-slate-400'
                    : 'border-slate-200 text-slate-500'
                }`}
              >
                <Grid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleUndo}
                disabled={strokes.length === 0}
                title="Undo last stroke"
                className={`p-1.5 rounded-md border disabled:opacity-40 cursor-pointer ${
                  dark ? 'border-slate-700 text-slate-300' : 'border-slate-200 text-slate-600'
                }`}
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleClear}
                title="Clear board"
                className="p-1.5 rounded-md border border-red-200/70 text-[#DC2626] hover:bg-red-500/10 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Drawing Canvas */}
          <div
            className={`relative h-56 select-none ${dark ? 'bg-slate-950' : 'bg-slate-50'}`}
            style={
              showGrid
                ? {
                    backgroundImage: dark
                      ? 'radial-gradient(#334155 1px, transparent 1px)'
                      : 'radial-gradient(#CBD5E1 1px, transparent 1px)',
                    backgroundSize: '16px 16px',
                  }
                : undefined
            }
          >
            <canvas
              ref={canvasRef}
              width={760}
              height={448}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className="w-full h-full touch-none cursor-crosshair"
            />
            {strokes.length === 0 && (
              <p
                className={`pointer-events-none absolute inset-0 flex items-center justify-center text-xs ${
                  dark ? 'text-slate-600' : 'text-slate-400'
                }`}
              >
                Sketch puzzles, seating grids, or rough arithmetic here
              </p>
            )}
          </div>
        </div>
      ) : (
        <div className="p-3 space-y-2">
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={8}
            placeholder="Type equations, seating order (e.g. A - C - B - D), or Venn notes..."
            className={`w-full p-2.5 text-xs font-mono rounded-lg border resize-none focus:outline-none focus:border-[#1D4ED8] ${
              dark
                ? 'bg-slate-950 border-slate-800 text-slate-100 placeholder:text-slate-600'
                : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400'
            }`}
          />
          <div className="flex items-center justify-between text-[11px]">
            <span className={dark ? 'text-slate-500' : 'text-slate-400'}>
              Local rough work (cleared on exit)
            </span>
            <button
              type="button"
              onClick={() => setNotes('')}
              className="font-semibold text-[#DC2626] hover:underline cursor-pointer"
            >
              Clear Notes
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
