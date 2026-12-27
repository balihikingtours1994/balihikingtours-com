import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { motion } from 'motion/react';
import { cn } from '../../lib/utils';

export default function SearchForm() {
  const navigate = useNavigate();
  const [keyword, setKeyword] = useState('');
  const [isFocused, setIsFocused] = useState(false);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams();
    if (keyword.trim()) {
      params.append('search', keyword.trim());
    }
    navigate(`/tours?${params.toString()}`);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.3 }}
      className="w-full relative z-40"
    >
      <form onSubmit={handleSearch} className="w-full">
        <div
          data-search-bar="true"
          className={cn(
            'bg-white rounded-[10px] p-1.5 pl-4 sm:pl-5 shadow-[0_20px_44px_-12px_rgba(0,0,0,0.12)] border transition-all duration-300 flex items-center gap-2.5',
            isFocused ? 'border-primary/40 ring-4 ring-primary/5' : 'border-gray-200'
          )}
          style={{ borderRadius: '10px' }}
        >
          <input
            type="text"
            placeholder="What do you want to experience?"
            value={keyword}
            onFocus={() => setIsFocused(true)}
            onBlur={() => setIsFocused(false)}
            onChange={(e) => setKeyword(e.target.value)}
            className="flex-1 bg-transparent border-none py-2 text-sm md:text-base font-semibold text-gray-950 placeholder:text-gray-400 focus:outline-none focus:ring-0"
          />
          <button
            type="submit"
            data-search-btn="true"
            aria-label="Search"
            className="bg-primary hover:bg-orange-700 text-white h-10 w-10 sm:h-11 sm:w-11 rounded-[8px] shadow-sm active:scale-95 transition-all duration-200 flex items-center justify-center shrink-0 cursor-pointer"
            style={{ borderRadius: '8px' }}
          >
            <Search className="h-4 w-4 sm:h-5 sm:w-5" />
          </button>
        </div>
      </form>
    </motion.div>
  );
}
