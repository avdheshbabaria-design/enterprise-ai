import React from 'react';
import { Check, CreditCard, Users, HardDrive, Clock, UserCheck, Sparkles } from 'lucide-react';

export const EnterprisePlan = () => {
  const planDetails = [
    { output: 'Strategy & Reasoning', credits: '5', generations: '5', humanTouch: '25' },
    { output: 'Social Caption Pack', credits: '1', generations: '14', humanTouch: '5' },
    { output: 'Standard Brand Image', credits: '2', generations: '15', humanTouch: '20' },
    { output: 'Studio Asset Renders', credits: '5', generations: '6', humanTouch: '50' },
    { output: 'Social Video (5-8s)', credits: '20', generations: '4', humanTouch: '200' },
    { output: 'Cinematic Video (5-8s)', credits: '40', generations: '2', humanTouch: '400' },
    { output: 'Voiceover (upto 1m)', credits: '2', generations: '3', humanTouch: '20' },
    { output: 'Social Music Track (30s)', credits: '3', generations: '3', humanTouch: '30' },
    { output: 'Studio Music Track (upto 3m)', credits: '6', generations: '1', humanTouch: '60' },
    { output: 'Agentic Campaign (53 Assets - Mix, Autosync)', credits: '250', generations: 'NA', humanTouch: '2250' },
  ];

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-8 bg-slate-50 dark:bg-slate-950">
      <div className="max-w-6xl mx-auto space-y-8">
        
        <div className="text-center space-y-4">
          <h1 className="text-3xl md:text-4xl font-bold text-slate-900 dark:text-white tracking-tight">
            Enterprise Plans
          </h1>
          <p className="text-slate-500 dark:text-slate-400 max-w-2xl mx-auto">
            Scale your brand's creative output with our comprehensive Agentic Pack. Designed for teams that need high-volume, high-quality assets.
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
          <div className="bg-amber-500/10 border-b border-amber-500/20 p-6 md:p-8">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <Sparkles className="text-amber-500" size={24} />
                  <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Agentic Pack</h2>
                </div>
                <div className="text-3xl font-bold text-slate-900 dark:text-white">
                  ₹25,000 <span className="text-base font-normal text-slate-500">/ pack</span>
                </div>
              </div>
              
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm text-slate-600 dark:text-slate-300">
                <div className="flex items-center gap-2">
                  <CreditCard size={16} className="text-amber-500" />
                  <span>2500 Credits (₹10/Credit)</span>
                </div>
                <div className="flex items-center gap-2">
                  <Users size={16} className="text-amber-500" />
                  <span>5 Users</span>
                </div>
                <div className="flex items-center gap-2">
                  <HardDrive size={16} className="text-amber-500" />
                  <span>250 GB Storage</span>
                </div>
                <div className="flex items-center gap-2">
                  <Clock size={16} className="text-amber-500" />
                  <span>6 Months Retention</span>
                </div>
                <div className="flex items-center gap-2 md:col-span-2">
                  <UserCheck size={16} className="text-amber-500" />
                  <span>Custom Handle with Account Manager</span>
                </div>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-300 font-medium border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-6 py-4">Creative Output</th>
                  <th className="px-6 py-4 text-right">Credits per Generation</th>
                  <th className="px-6 py-4 text-right">Generations per Campaign</th>
                  <th className="px-6 py-4 text-right">Last-Mile Human-Touch Credits (Per Item)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {planDetails.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                    <td className="px-6 py-4 font-medium text-slate-900 dark:text-white">
                      {row.output}
                    </td>
                    <td className="px-6 py-4 text-right text-slate-600 dark:text-slate-400">
                      {row.credits}
                    </td>
                    <td className="px-6 py-4 text-right text-slate-600 dark:text-slate-400">
                      {row.generations}
                    </td>
                    <td className="px-6 py-4 text-right text-slate-600 dark:text-slate-400">
                      {row.humanTouch}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

      </div>
    </div>
  );
};
