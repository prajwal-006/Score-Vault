import { useState } from 'react';
import { Delete, X } from 'lucide-react';

interface ExamCalculatorProps {
  dark?: boolean;
  onClose: () => void;
}

export function ExamCalculator({ dark = false, onClose }: ExamCalculatorProps) {
  const [display, setDisplay] = useState('0');
  const [storedValue, setStoredValue] = useState<number | null>(null);
  const [operator, setOperator] = useState<'+' | '-' | '*' | '/' | null>(null);
  const [waitingForOperand, setWaitingForOperand] = useState(false);

  const inputDigit = (digit: string) => {
    if (waitingForOperand) {
      setDisplay(digit);
      setWaitingForOperand(false);
    } else {
      setDisplay((prev) => (prev === '0' ? digit : prev.length < 14 ? prev + digit : prev));
    }
  };

  const inputDecimal = () => {
    if (waitingForOperand) {
      setDisplay('0.');
      setWaitingForOperand(false);
      return;
    }
    if (!display.includes('.')) {
      setDisplay((prev) => `${prev}.`);
    }
  };

  const compute = (left: number, right: number, op: '+' | '-' | '*' | '/'): number => {
    switch (op) {
      case '+':
        return left + right;
      case '-':
        return left - right;
      case '*':
        return left * right;
      case '/':
        return right === 0 ? NaN : left / right;
    }
  };

  const formatNum = (val: number): string => {
    if (!Number.isFinite(val)) return 'Error';
    const rounded = Number(val.toPrecision(10));
    return String(rounded).slice(0, 14);
  };

  const performOperator = (nextOp: '+' | '-' | '*' | '/') => {
    const inputVal = parseFloat(display);
    if (storedValue === null) {
      setStoredValue(inputVal);
    } else if (operator && !waitingForOperand) {
      const result = compute(storedValue, inputVal, operator);
      setDisplay(formatNum(result));
      setStoredValue(Number.isFinite(result) ? result : null);
    }
    setWaitingForOperand(true);
    setOperator(nextOp);
  };

  const handleEquals = () => {
    if (operator === null || storedValue === null) return;
    const inputVal = parseFloat(display);
    const result = compute(storedValue, inputVal, operator);
    setDisplay(formatNum(result));
    setStoredValue(null);
    setOperator(null);
    setWaitingForOperand(true);
  };

  const handleClear = () => {
    setDisplay('0');
    setStoredValue(null);
    setOperator(null);
    setWaitingForOperand(false);
  };

  const handleBackspace = () => {
    if (waitingForOperand) return;
    setDisplay((prev) => (prev.length <= 1 || prev === 'Error' ? '0' : prev.slice(0, -1)));
  };

  const applyUnary = (fn: (x: number) => number) => {
    const val = parseFloat(display);
    if (!Number.isFinite(val)) return;
    setDisplay(formatNum(fn(val)));
    setWaitingForOperand(true);
  };

  const cardCls = dark
    ? 'bg-slate-900 border-slate-700 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const screenCls = dark
    ? 'bg-slate-950 border-slate-800 text-white'
    : 'bg-slate-50 border-slate-200 text-slate-900';
  const numBtn = dark
    ? 'bg-slate-800 hover:bg-slate-700 text-slate-100 border-slate-700'
    : 'bg-white hover:bg-slate-50 text-slate-900 border-slate-200';
  const fnBtn = dark
    ? 'bg-slate-800/70 hover:bg-slate-700 text-slate-300 border-slate-700'
    : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200';
  const opBtn = dark
    ? 'bg-blue-950/60 hover:bg-blue-900 text-blue-300 border-blue-800'
    : 'bg-blue-50 hover:bg-blue-100 text-[#1D4ED8] border-blue-200';

  return (
    <div
      className={`fixed bottom-5 right-5 z-40 w-72 rounded-xl border shadow-xl overflow-hidden ${cardCls}`}
      role="region"
      aria-label="Exam scientific calculator"
    >
      <div
        className={`px-3.5 py-2.5 border-b flex items-center justify-between text-xs font-semibold ${
          dark ? 'border-slate-800 text-slate-300' : 'border-slate-200 text-slate-700'
        }`}
      >
        <span>Quick Calculator</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close calculator"
          className="p-1 rounded hover:bg-slate-500/15 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="p-3 space-y-2.5">
        <div className={`px-3 py-2.5 rounded-lg border text-right font-mono tabular-nums ${screenCls}`}>
          <div className="text-[10px] text-slate-400 h-3.5">
            {storedValue !== null && operator ? `${storedValue} ${operator}` : ''}
          </div>
          <div className="text-xl font-bold truncate">{display}</div>
        </div>

        <div className="grid grid-cols-4 gap-1.5 text-xs font-mono font-semibold">
          <button type="button" onClick={() => applyUnary((x) => Math.sqrt(x))} className={`py-2 rounded-lg border cursor-pointer ${fnBtn}`}>
            √x
          </button>
          <button type="button" onClick={() => applyUnary((x) => x * x)} className={`py-2 rounded-lg border cursor-pointer ${fnBtn}`}>
            x²
          </button>
          <button type="button" onClick={() => applyUnary((x) => x / 100)} className={`py-2 rounded-lg border cursor-pointer ${fnBtn}`}>
            %
          </button>
          <button
            type="button"
            onClick={handleClear}
            className={`py-2 rounded-lg border cursor-pointer ${
              dark
                ? 'border-red-500/35 bg-red-500/15 text-red-300 hover:bg-red-500/25'
                : 'border-red-200 bg-red-50 text-[#DC2626] hover:bg-red-100'
            }`}
          >
            AC
          </button>

          {['7', '8', '9'].map((d) => (
            <button key={d} type="button" onClick={() => inputDigit(d)} className={`py-2.5 rounded-lg border cursor-pointer ${numBtn}`}>
              {d}
            </button>
          ))}
          <button type="button" onClick={() => performOperator('/')} className={`py-2.5 rounded-lg border cursor-pointer ${opBtn}`}>
            ÷
          </button>

          {['4', '5', '6'].map((d) => (
            <button key={d} type="button" onClick={() => inputDigit(d)} className={`py-2.5 rounded-lg border cursor-pointer ${numBtn}`}>
              {d}
            </button>
          ))}
          <button type="button" onClick={() => performOperator('*')} className={`py-2.5 rounded-lg border cursor-pointer ${opBtn}`}>
            ×
          </button>

          {['1', '2', '3'].map((d) => (
            <button key={d} type="button" onClick={() => inputDigit(d)} className={`py-2.5 rounded-lg border cursor-pointer ${numBtn}`}>
              {d}
            </button>
          ))}
          <button type="button" onClick={() => performOperator('-')} className={`py-2.5 rounded-lg border cursor-pointer ${opBtn}`}>
            −
          </button>

          <button type="button" onClick={() => applyUnary((x) => -x)} className={`py-2.5 rounded-lg border cursor-pointer ${fnBtn}`}>
            ±
          </button>
          <button type="button" onClick={() => inputDigit('0')} className={`py-2.5 rounded-lg border cursor-pointer ${numBtn}`}>
            0
          </button>
          <button type="button" onClick={inputDecimal} className={`py-2.5 rounded-lg border cursor-pointer ${numBtn}`}>
            .
          </button>
          <button type="button" onClick={() => performOperator('+')} className={`py-2.5 rounded-lg border cursor-pointer ${opBtn}`}>
            +
          </button>

          <button type="button" onClick={handleBackspace} className={`py-2 rounded-lg border flex items-center justify-center cursor-pointer ${fnBtn}`} aria-label="Backspace">
            <Delete className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => applyUnary((x) => (x === 0 ? NaN : 1 / x))} className={`py-2 rounded-lg border cursor-pointer ${fnBtn}`}>
            1/x
          </button>
          <button
            type="button"
            onClick={handleEquals}
            className="col-span-2 py-2 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white cursor-pointer"
          >
            =
          </button>
        </div>
      </div>
    </div>
  );
}
