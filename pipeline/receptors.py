"""Registry of the 19 receptor/transporter PET maps (Hansen et al. 2022 set).

Each entry names the neuromaps annotation used, the genes that encode the
target (used to resolve ChEMBL targets), and provenance for the UI.

Where Hansen et al. combined several datasets of one tracer, we use a single
dataset (generally the largest cohort available via neuromaps) so every
painted vertex traces back to exactly one published map.
"""

RECEPTORS = [
    # nm = neuromaps (source, desc, space, res); genes[0] is the protein used to find ChEMBL targets;
    # require = genes that must all be components of a ChEMBL complex target. N/age come from neuromaps metadata.
    dict(id="5HT1A", label="5-HT1A", system="serotonin", nm=("savli2012", "way100635", "MNI152", "3mm"),
         tracer="[11C]WAY-100635", citation="Savli et al. 2012, NeuroImage", genes=["HTR1A"]),
    dict(id="5HT1B", label="5-HT1B", system="serotonin", nm=("beliveau2017", "az10419369", "MNI152", "1mm"),
         tracer="[11C]AZ10419369", citation="Beliveau et al. 2017, J Neurosci", genes=["HTR1B"]),
    dict(id="5HT2A", label="5-HT2A", system="serotonin", nm=("beliveau2017", "cimbi36", "MNI152", "1mm"),
         tracer="[11C]Cimbi-36", citation="Beliveau et al. 2017, J Neurosci", genes=["HTR2A"]),
    dict(id="5HT4", label="5-HT4", system="serotonin", nm=("beliveau2017", "sb207145", "MNI152", "1mm"),
         tracer="[11C]SB207145", citation="Beliveau et al. 2017, J Neurosci", genes=["HTR4"]),
    dict(id="5HT6", label="5-HT6", system="serotonin", nm=("radnakrishnan2018", "gsk215083", "MNI152", "1mm"),
         tracer="[11C]GSK215083", citation="Radhakrishnan et al. 2018, J Nucl Med", genes=["HTR6"]),
    dict(id="5HTT", label="5-HTT (SERT)", system="serotonin", nm=("beliveau2017", "dasb", "MNI152", "1mm"),
         tracer="[11C]DASB", citation="Beliveau et al. 2017, J Neurosci", genes=["SLC6A4"]),
    dict(id="A4B2", label="α4β2 nicotinic", system="acetylcholine", nm=("hillmer2016", "flubatine", "MNI152", "1mm"),
         tracer="[18F]flubatine", citation="Hillmer et al. 2016, NeuroImage", genes=["CHRNA4", "CHRNB2"],
         require=["CHRNA4", "CHRNB2"]),
    dict(id="M1", label="M1 muscarinic", system="acetylcholine", nm=("naganawa2020", "lsn3172176", "MNI152", "1mm"),
         tracer="[11C]LSN3172176", citation="Naganawa et al. 2021, J Nucl Med", genes=["CHRM1"]),
    dict(id="VAChT", label="VAChT", system="acetylcholine", nm=("aghourian2017", "feobv", "MNI152", "1mm"),
         tracer="[18F]FEOBV", citation="Aghourian et al. 2017, Mol Psychiatry", genes=["SLC18A3"]),
    dict(id="CB1", label="CB1 cannabinoid", system="cannabinoid", nm=("normandin2015", "omar", "MNI152", "1mm"),
         tracer="[11C]OMAR", citation="Normandin et al. 2015, J Nucl Med", genes=["CNR1"]),
    dict(id="D1", label="D1 dopamine", system="dopamine", nm=("kaller2017", "sch23390", "MNI152", "3mm"),
         tracer="[11C]SCH23390", citation="Kaller et al. 2017, EJNMMI Res", genes=["DRD1"]),
    dict(id="D2", label="D2/D3 dopamine", system="dopamine", nm=("sandiego2015", "flb457", "MNI152", "1mm"),
         tracer="[11C]FLB-457", citation="Sandiego et al. 2015, Synapse", genes=["DRD2"],
         note="FLB-457 is a high-affinity D2/D3 ligand tuned for extrastriatal receptors; striatal binding is underestimated."),
    dict(id="DAT", label="DAT", system="dopamine", nm=("dukart2018", "fpcit", "MNI152", "3mm"),
         tracer="[123I]FP-CIT (SPECT)", citation="Dukart et al. 2018, Hum Brain Mapp", genes=["SLC6A3"]),
    dict(id="GABAA", label="GABA-A (BZ site)", system="GABA", nm=("norgaard2021", "flumazenil", "MNI152", "1mm"),
         tracer="[11C]flumazenil", citation="Nørgaard et al. 2021, NeuroImage", genes=["GABRG2"],
         note="Flumazenil labels the benzodiazepine site of α1/2/3/5γ2-containing GABA-A receptors."),
    dict(id="NMDA", label="NMDA", system="glutamate", nm=("galovic2021", "ge179", "MNI152", "1mm"),
         tracer="[18F]GE-179", citation="Galovic et al. 2021, NeuroImage", genes=["GRIN1"],
         note="GE-179 binds the channel (PCP) site of open NMDA receptors, the same site as ketamine and memantine."),
    dict(id="mGluR5", label="mGluR5", system="glutamate", nm=("smart2019", "abp688", "MNI152", "1mm"),
         tracer="[11C]ABP688", citation="Smart et al. 2019, Neuropsychopharmacology", genes=["GRM5"]),
    dict(id="H3", label="H3 histamine", system="histamine", nm=("gallezot2017", "gsk189254", "MNI152", "1mm"),
         tracer="[11C]GSK189254", citation="Gallezot et al. 2017, J Cereb Blood Flow Metab", genes=["HRH3"]),
    dict(id="MOR", label="μ-opioid (MOR)", system="opioid", nm=("kantonen2020", "carfentanil", "MNI152", "3mm"),
         tracer="[11C]carfentanil", citation="Kantonen et al. 2020, NeuroImage", genes=["OPRM1"]),
    dict(id="NET", label="NET", system="noradrenaline", nm=("ding2010", "mrb", "MNI152", "1mm"),
         tracer="[11C]MRB", citation="Ding et al. 2010, Synapse", genes=["SLC6A2"]),
]

SYSTEM_COLORS = {
    "serotonin": "#c084fc", "dopamine": "#f97316", "acetylcholine": "#22d3ee", "GABA": "#60a5fa",
    "glutamate": "#facc15", "cannabinoid": "#4ade80", "histamine": "#f472b6", "opioid": "#f87171",
    "noradrenaline": "#a3e635",
}
