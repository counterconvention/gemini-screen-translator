import React from 'react';
import { OptionsPreview } from './components/OptionsPreview';

export default function App() {
  return (
    <div className="min-h-screen bg-[#000000] text-zinc-100 flex flex-col font-sans selection:bg-white selection:text-black">
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-6 sm:px-6">
        <OptionsPreview />
      </main>
    </div>
  );
}
