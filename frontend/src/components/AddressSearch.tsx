import { useEffect, useRef, useState } from 'react';
import { fetchAddressSuggestions } from '../lib/api';

interface AddressSearchProps {
  onSearch: (address: string) => void;
  loading: boolean;
}

// Real addresses picked by scoring candidates against the live API, not
// guesses: the first returns data from nearly every connector (assessed value,
// ~80 nearby permits, schools, childcare, liquor stores); the second is inside
// a mapped floodplain with an Elevated wildfire history, so it exercises the
// hazard side of the app instead. The old default ("212 Sumac Ridge Lane,
// Coquitlam") is a fictional address that neither geocoder recognises.
const EXAMPLES: { address: string; label: string; hint: string }[] = [
  {
    address: '3555 West 18th Avenue, Vancouver, BC',
    label: '3555 West 18th Ave, Vancouver',
    hint: 'assessed value, permits, amenities',
  },
  {
    address: '540 Victoria Street, Kamloops, BC',
    label: '540 Victoria St, Kamloops',
    hint: 'floodplain + wildfire history',
  },
];
const DEFAULT_ADDRESS = EXAMPLES[0].address;
const DEBOUNCE_MS = 250;

export function AddressSearch({ onSearch, loading }: AddressSearchProps) {
  const [value, setValue] = useState(DEFAULT_ADDRESS);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(-1);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  function handleChange(next: string) {
    setValue(next);
    setHighlighted(-1);
    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (next.trim().length < 3) {
      setSuggestions([]);
      setOpen(false);
      return;
    }

    debounceRef.current = setTimeout(async () => {
      const results = await fetchAddressSuggestions(next);
      setSuggestions(results.map((r) => r.label));
      setOpen(results.length > 0);
    }, DEBOUNCE_MS);
  }

  function selectSuggestion(label: string) {
    setValue(label);
    setSuggestions([]);
    setOpen(false);
    onSearch(label);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlighted((i) => Math.min(i + 1, suggestions.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlighted((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && highlighted >= 0) {
      e.preventDefault();
      selectSuggestion(suggestions[highlighted]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  }

  function searchExample(address: string) {
    setValue(address);
    setSuggestions([]);
    setOpen(false);
    onSearch(address);
  }

  return (
    <div className="flex flex-col gap-1.5">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setOpen(false);
          if (value.trim()) onSearch(value.trim());
        }}
      >
        <div ref={wrapperRef} className="relative flex-1">
          <input
            className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
            value={value}
            onChange={(e) => handleChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onFocus={() => suggestions.length > 0 && setOpen(true)}
            placeholder="Street address, city, BC"
            autoComplete="off"
            role="combobox"
            aria-expanded={open}
            aria-autocomplete="list"
          />

          {open && suggestions.length > 0 && (
            <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-md border border-neutral-200 bg-white text-sm shadow-lg">
              {suggestions.map((label, i) => (
                <li
                  key={label}
                  // onMouseDown, not onClick: fires before the input's onBlur,
                  // so selecting a suggestion doesn't get pre-empted by the
                  // dropdown closing first.
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectSuggestion(label);
                  }}
                  className={`cursor-pointer px-3 py-2 ${
                    i === highlighted ? 'bg-teal-50 text-teal-900' : 'hover:bg-neutral-50'
                  }`}
                >
                  {label}
                </li>
              ))}
            </ul>
          )}
        </div>

        <button
          type="submit"
          disabled={loading}
          className="rounded-md bg-teal-700 px-5 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {loading ? 'Looking up…' : 'Look Up'}
        </button>
      </form>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-neutral-400">
        <span>Try an example:</span>
        {EXAMPLES.map((ex) => (
          <button
            key={ex.address}
            type="button"
            disabled={loading}
            onClick={() => searchExample(ex.address)}
            className="rounded-full border border-neutral-200 bg-white px-2.5 py-0.5 text-neutral-600 hover:border-teal-600 hover:text-teal-800 disabled:opacity-50"
          >
            {ex.label} <span className="text-neutral-400">· {ex.hint}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
