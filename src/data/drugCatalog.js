/**
 * Curated drug library baked by scripts/build-drugs.mjs. `name` must resolve in PubChem
 * unless a ChEMBL id is pinned as the third element.
 * Any other compound can be looked up live from the UI.
 */
export const DRUG_CATALOG = [
  // Antipsychotics
  ['haloperidol', 'Antipsychotic (typical)'],
  ['chlorpromazine', 'Antipsychotic (typical)'],
  ['clozapine', 'Antipsychotic (atypical)'],
  ['olanzapine', 'Antipsychotic (atypical)'],
  ['quetiapine', 'Antipsychotic (atypical)'],
  ['risperidone', 'Antipsychotic (atypical)'],
  ['aripiprazole', 'Antipsychotic (partial agonist)'],
  ['cariprazine', 'Antipsychotic (partial agonist)'],
  ['brexpiprazole', 'Antipsychotic (partial agonist)'],
  ['lurasidone', 'Antipsychotic (atypical)'],
  ['ziprasidone', 'Antipsychotic (atypical)'],
  ['amisulpride', 'Antipsychotic (atypical)'],
  ['pimavanserin', 'Antipsychotic (5-HT2A inverse agonist)'],
  ['xanomeline', 'Antipsychotic (muscarinic agonist)'],
  // Antidepressants / anxiolytics
  ['fluoxetine', 'Antidepressant (SSRI)'],
  ['sertraline', 'Antidepressant (SSRI)'],
  ['escitalopram', 'Antidepressant (SSRI)'],
  ['paroxetine', 'Antidepressant (SSRI)'],
  ['venlafaxine', 'Antidepressant (SNRI)'],
  ['duloxetine', 'Antidepressant (SNRI)'],
  ['bupropion', 'Antidepressant (NDRI)'],
  ['mirtazapine', 'Antidepressant (NaSSA)'],
  ['vortioxetine', 'Antidepressant (multimodal)'],
  ['vilazodone', 'Antidepressant (multimodal)'],
  ['trazodone', 'Antidepressant (SARI)'],
  ['amitriptyline', 'Antidepressant (tricyclic)'],
  ['imipramine', 'Antidepressant (tricyclic)'],
  ['desipramine', 'Antidepressant (tricyclic)'],
  ['nortriptyline', 'Antidepressant (tricyclic)'],
  ['esketamine', 'Antidepressant (NMDA antagonist)'],
  ['buspirone', 'Anxiolytic (5-HT1A partial agonist)'],
  // GABAergic
  ['diazepam', 'Benzodiazepine'],
  ['alprazolam', 'Benzodiazepine'],
  ['lorazepam', 'Benzodiazepine'],
  ['midazolam', 'Benzodiazepine'],
  ['zolpidem', 'Hypnotic (Z-drug)'],
  ['flumazenil', 'Benzodiazepine antagonist'],
  // Glutamatergic
  ['ketamine', 'Anaesthetic (NMDA antagonist)'],
  ['memantine', 'Dementia (NMDA antagonist)'],
  ['dextromethorphan', 'Antitussive (NMDA antagonist)'],
  ['phencyclidine', 'Dissociative (NMDA antagonist)'],
  ['mavoglurant', 'Investigational (mGluR5 NAM)'],
  ['basimglurant', 'Investigational (mGluR5 NAM)'],
  // Opioids
  ['morphine', 'Opioid agonist'],
  ['fentanyl', 'Opioid agonist'],
  ['oxycodone', 'Opioid agonist'],
  ['methadone', 'Opioid agonist'],
  ['buprenorphine', 'Opioid partial agonist', 'CHEMBL511142'], // PubChem lists no ChEMBL xref,
  ['tramadol', 'Opioid (weak) + SNRI', 'CHEMBL1066'], // PubChem's first ChEMBL id is a stereoisomer
  ['naloxone', 'Opioid antagonist'],
  ['naltrexone', 'Opioid antagonist'],
  // Stimulants & wake-promoting
  ['methylphenidate', 'Stimulant (DAT/NET inhibitor)'],
  ['amphetamine', 'Stimulant (releaser)'],
  ['cocaine', 'Stimulant (monoamine reuptake inhibitor)'],
  ['modafinil', 'Wake-promoting'],
  ['solriamfetol', 'Wake-promoting (DNRI)'],
  ['atomoxetine', 'ADHD (NET inhibitor)'],
  ['pitolisant', 'Wake-promoting (H3 inverse agonist)'],
  // Psychedelics & entactogens
  ['lysergide', 'Psychedelic'],
  ['psilocin', 'Psychedelic'],
  ['N,N-dimethyltryptamine', 'Psychedelic'],
  ['MDMA', 'Entactogen'],
  // Parkinson's & movement
  ['pramipexole', 'Dopamine agonist'],
  ['ropinirole', 'Dopamine agonist'],
  ['bromocriptine', 'Dopamine agonist'],
  ['apomorphine', 'Dopamine agonist'],
  ['tetrabenazine', 'VMAT2 inhibitor'],
  ['biperiden', 'Anticholinergic'],
  // Cholinergic
  ['nicotine', 'Nicotinic agonist', 'CHEMBL3'], // PubChem lists no ChEMBL xref for nicotine
  ['varenicline', 'Nicotinic partial agonist'],
  ['scopolamine', 'Muscarinic antagonist'],
  ['donepezil', 'Cholinesterase inhibitor'],
  ['vesamicol', 'Research tool (VAChT inhibitor)'],
  // Cannabinoids
  ['dronabinol', 'Cannabinoid agonist'],
  ['cannabidiol', 'Cannabinoid'],
  ['rimonabant', 'CB1 inverse agonist (withdrawn)'],
  // Serotonergic, other
  ['sumatriptan', 'Antimigraine (triptan)'],
  ['prucalopride', 'Prokinetic (5-HT4 agonist)'],
  ['ondansetron', 'Antiemetic (5-HT3 antagonist)'],
  ['metoclopramide', 'Antiemetic (D2 antagonist)'],
  ['domperidone', 'Antiemetic (peripheral D2 antagonist)'],
  ['idalopirdine', 'Investigational (5-HT6 antagonist)'],
  // Misc
  ['diphenhydramine', 'Antihistamine (H1)'],
  ['caffeine', 'Adenosine antagonist'],
  ['lithium carbonate', 'Mood stabiliser'],
].map(([name, cls, chemblId]) => ({ name, cls, chemblId }));
