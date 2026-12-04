/**
 * Short, textbook-level teaching notes: what engaging each mapped target is classically
 * associated with, and where. Written as hypotheses to explore, not clinical guidance.
 */
export const RECEPTOR_NOTES = {
  '5HT1A': 'Dense in hippocampus, entorhinal/cingulate cortex and raphe (autoreceptors). Agonism is anxiolytic (buspirone); autoreceptor desensitisation is one account of the delayed SSRI response.',
  '5HT1B': 'Highest in pallidum and striatum (terminal autoreceptors and heteroreceptors). Triptans act mainly on cranial vessels and trigeminal terminals, outside this map.',
  '5HT2A': 'Concentrated in neocortex, especially visual and association areas. Agonism drives psychedelic effects. Antagonism adds to atypical antipsychotic action and may lower EPS liability.',
  '5HT4': 'Striatum and hippocampus. Agonists are prokinetic in the gut (prucalopride). Central agonism is studied for cognition and fast antidepressant effects.',
  '5HT6': 'Striatum and cortex. Antagonists were tested for cognition in Alzheimer\'s disease and failed in phase 3.',
  '5HTT': 'Highest in raphe, thalamus, striatum and limbic regions. Inhibition (SSRIs/SNRIs) is antidepressant. Early anxiety, sexual dysfunction and GI effects are common.',
  A4B2: 'Highest in thalamus. Nicotine reward runs through α4β2 on mesolimbic dopamine neurons. Partial agonism (varenicline) reduces craving and the reward from smoking.',
  M1: 'Cortex, hippocampus and striatum. Antagonism (anticholinergic burden) is linked to memory impairment and delirium, especially in older adults. M1/M4 agonism (xanomeline) is antipsychotic.',
  VAChT: 'Marks cholinergic terminals: dense in striatum (interneurons), thalamus and cortex. Loss tracks with cognitive decline in Parkinson\'s and Alzheimer\'s disease.',
  CB1: 'Among the most abundant GPCRs in the brain: pallidum, striatum, hippocampus, cortex and cerebellum. Agonism impairs memory (hippocampus) and motor control and increases appetite. Inverse agonism (rimonabant) caused depression and anxiety.',
  D1: 'Striatum (direct pathway) and prefrontal cortex. D1 signalling in PFC follows an inverted-U for working memory.',
  D2: 'Striatum (indirect pathway), plus lower extrastriatal levels. Antagonism: antipsychotic efficacy (mesolimbic), extrapyramidal symptoms (dorsal striatum) and hyperprolactinaemia (pituitary, outside the BBB). Agonism: anti-parkinsonian, nausea and impulse-control disorders.',
  DAT: 'Striatum and nucleus accumbens. Blockade or reversal (cocaine, methylphenidate, amphetamine) raises synaptic dopamine and drives reward, reinforcement and abuse liability.',
  GABAA: 'Benzodiazepine-site receptors are widespread, highest in cortex (especially occipital). Positive modulation produces sedation, anxiolysis, anterograde amnesia and anticonvulsant effects. Ataxia arises partly in the cerebellum, which is not mapped here.',
  NMDA: 'Channel-site binding is broad across cortex, hippocampus, striatum and thalamus. Channel blockers produce dissociation and psychotomimetic effects (ketamine, PCP), rapid antidepressant action (esketamine), and, at low affinity, tolerability (memantine).',
  mGluR5: 'Cortex, striatum, hippocampus and accumbens. Negative allosteric modulators were tested for fragile X syndrome, L-DOPA-induced dyskinesia and depression, with mixed results.',
  H3: 'Presynaptic auto- and heteroreceptor, high in striatum and cortex. Antagonism or inverse agonism (pitolisant) increases histamine release and wakefulness.',
  MOR: 'Thalamus, striatum, accumbens and amygdala, plus brainstem nuclei. Agonism: analgesia (thalamus, PAG), reward and dependence (accumbens), respiratory depression (brainstem). The brainstem surface here undersamples deep nuclei.',
  NET: 'Thalamus, brainstem (locus coeruleus) and cortex. Inhibition increases arousal and attention (atomoxetine) and adds to SNRI and tricyclic effects. Peripheral effects include raised heart rate and blood pressure.',
};

export const ACTION_LABELS = {
  AGONIST: 'agonist', ANTAGONIST: 'antagonist', 'PARTIAL AGONIST': 'partial agonist', 'INVERSE AGONIST': 'inverse agonist',
  INHIBITOR: 'inhibitor', 'POSITIVE ALLOSTERIC MODULATOR': 'PAM', 'NEGATIVE ALLOSTERIC MODULATOR': 'NAM',
  BLOCKER: 'blocker', 'RELEASING AGENT': 'releaser', MODULATOR: 'modulator', OPENER: 'opener',
};
