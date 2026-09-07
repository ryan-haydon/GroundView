import { useState } from 'react';

interface AddressSearchProps {
  onSearch: (address: string) => void;
  loading: boolean;
}

const EXAMPLE_ADDRESS = '212 Sumac Ridge Lane, Coquitlam, BC';

export function AddressSearch({ onSearch, loading }: AddressSearchProps) {
  const [value, setValue] = useState(EXAMPLE_ADDRESS);

  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) onSearch(value.trim());
      }}
    >
      <input
        className="flex-1 rounded-md border border-neutral-300 px-3 py-2 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Street address, city, BC"
      />
      <button
        type="submit"
        disabled={loading}
        className="rounded-md bg-teal-700 px-5 py-2 text-sm font-medium text-white disabled:opacity-50"
      >
        {loading ? 'Looking up…' : 'Look Up'}
      </button>
    </form>
  );
}
