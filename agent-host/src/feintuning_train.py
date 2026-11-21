# AIRIS – Sprachmodell feintunen (LoRA/QLoRA mit Unsloth), gestartet von agent-host/src/feintuning.ts.
# Aufruf: python feintuning_train.py auftrag.json
# Fortschritt als Zeilen „AIRIS {json}“ auf stdout (phase/text, schritt/schritte/verlust, datei, fehler).
# Ergebnis: <ausgabe>/adapter.gguf (LoRA-Adapter, mit llama.cpp convert_lora_to_gguf.py umgewandelt)
#           oder mit „einbacken“ zusätzlich <ausgabe>/modell-q8_0.gguf (Adapter in das Basismodell eingerechnet).
import json
import os
import subprocess
import sys


def melde(**m):
    print("AIRIS " + json.dumps(m, ensure_ascii=False), flush=True)


def main():
    a = json.load(open(sys.argv[1], encoding="utf-8"))
    os.makedirs(a["ausgabe"], exist_ok=True)
    melde(phase="laden", text="Unsloth startet …")
    import unsloth  # noqa: F401 – muss vor transformers/trl geladen werden (Patches)
    from unsloth import FastLanguageModel
    import torch

    qlora = a["art"] == "qlora"
    melde(phase="laden", text=f"Basismodell {a['basis_hf']} wird geladen ({'4 Bit' if qlora else 'bf16'}) – der erste Lauf lädt es herunter …")
    try:
        model, tokenizer = FastLanguageModel.from_pretrained(
            model_name=a["basis_hf"], max_seq_length=a["seq"], load_in_4bit=qlora, dtype=None, full_finetuning=False)
        lade = FastLanguageModel
    except Exception as e:  # Qwen3.5 ist ein Bild+Text-Modell: neuere Unsloth-Versionen laden es über FastModel
        melde(text=f"FastLanguageModel ging nicht ({str(e)[:120]}), versuche FastModel …")
        from unsloth import FastModel
        model, tokenizer = FastModel.from_pretrained(
            model_name=a["basis_hf"], max_seq_length=a["seq"], load_in_4bit=qlora, dtype=None, full_finetuning=False)
        lade = FastModel

    model = lade.get_peft_model(
        model, r=a["rang"], lora_alpha=a["alpha"], lora_dropout=0, bias="none",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
        use_gradient_checkpointing="unsloth", random_state=42)
    tok = getattr(tokenizer, "tokenizer", tokenizer)  # Prozessor (Bild-Modelle) → Text-Tokenizer

    from datasets import load_dataset
    melde(phase="daten", text="Trainingsdaten werden vorbereitet …")
    dateien = {"train": a["training"], **({"test": a["pruefung"]} if a.get("pruefung") else {})}
    ds = load_dataset("json", data_files=dateien)

    def text(b):
        return {"text": [tok.apply_chat_template(m, tokenize=False, add_generation_prompt=False) for m in b["messages"]]}

    ds = ds.map(text, batched=True, remove_columns=ds["train"].column_names, num_proc=1)

    from transformers import TrainerCallback
    from trl import SFTConfig, SFTTrainer
    import inspect

    class Fortschritt(TrainerCallback):
        def on_log(self, args, state, control, logs=None, **kw):
            logs = logs or {}
            m = {"schritt": state.global_step, "schritte": state.max_steps}
            if "loss" in logs:
                m["verlust"] = round(float(logs["loss"]), 4)
            if "eval_loss" in logs:
                m["pruefverlust"] = round(float(logs["eval_loss"]), 4)
            melde(**m)

    bf16 = torch.cuda.is_available() and torch.cuda.is_bf16_supported()
    k = dict(
        dataset_text_field="text", per_device_train_batch_size=a["batch"], gradient_accumulation_steps=a["grad_akk"],
        num_train_epochs=a["epochen"], learning_rate=a["lernrate"], warmup_ratio=0.05, lr_scheduler_type="linear",
        optim="adamw_8bit", weight_decay=0.01, logging_steps=1, save_strategy="no", seed=42, report_to="none",
        output_dir=os.path.join(a["ausgabe"], "lauf"), bf16=bf16, fp16=not bf16,
        dataset_num_proc=1, dataloader_num_workers=0)  # Windows: keine Unterprozesse beim Datenladen
    felder = inspect.signature(SFTConfig.__init__).parameters
    k["max_length" if "max_length" in felder else "max_seq_length"] = a["seq"]  # TRL ≥ 0.20 heißt es max_length
    tk = "processing_class" if "processing_class" in inspect.signature(SFTTrainer.__init__).parameters else "tokenizer"
    trainer = SFTTrainer(model=model, **{tk: tok}, train_dataset=ds["train"], eval_dataset=ds.get("test"),
                         args=SFTConfig(**{x: y for x, y in k.items() if x in felder}), callbacks=[Fortschritt()])
    try:  # nur die Antworten lernen, nicht die Fragen (Qwen-Chatformat)
        from unsloth.chat_templates import train_on_responses_only
        trainer = train_on_responses_only(trainer, instruction_part="<|im_start|>user\n", response_part="<|im_start|>assistant\n")
    except Exception as e:
        melde(text=f"Hinweis: lerne ganze Gespräche ({str(e)[:100]})")

    melde(phase="training", text="Training läuft …")
    trainer.train()
    if ds.get("test") is not None:
        melde(text="Prüfung mit zurückgehaltenen Beispielen …")
        e = trainer.evaluate()
        melde(pruefverlust=round(float(e.get("eval_loss", 0)), 4))

    melde(phase="speichern", text="Adapter wird gespeichert …")
    adapter = os.path.join(a["ausgabe"], "adapter")
    model.save_pretrained(adapter)
    tok.save_pretrained(adapter)

    # Nur config.json/Tokenizer des Originalmodells (für die Umwandlung) – die Gewichte liegen schon im Cache oder werden nicht gebraucht
    from huggingface_hub import snapshot_download
    basis = snapshot_download(a["basis_cfg"], allow_patterns=["*.json", "tokenizer*", "*.model", "*.txt", "*.tiktoken"])
    umwandeln = os.path.join(a["llama_cpp"], "convert_lora_to_gguf.py")
    ziel = os.path.join(a["ausgabe"], "adapter.gguf")
    melde(phase="umwandeln", text="Adapter wird in GGUF umgewandelt (llama.cpp) …")
    r = subprocess.run([sys.executable, umwandeln, adapter, "--outfile", ziel, "--outtype", "f16", "--base", basis],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode != 0 or not os.path.exists(ziel):
        raise RuntimeError("convert_lora_to_gguf.py: " + (r.stderr or r.stdout).strip()[-600:])
    melde(datei=ziel, art="adapter")

    if a.get("einbacken"):
        melde(phase="einbacken", text="Adapter wird in das Basismodell eingerechnet (16 Bit) …")
        del trainer
        torch.cuda.empty_cache()
        zusammen = os.path.join(a["ausgabe"], "zusammen")
        model.save_pretrained_merged(zusammen, tokenizer, save_method="merged_16bit")
        gguf = os.path.join(a["ausgabe"], "modell-q8_0.gguf")
        melde(text="Modell wird in GGUF (Q8_0) umgewandelt …")
        r = subprocess.run([sys.executable, os.path.join(a["llama_cpp"], "convert_hf_to_gguf.py"), zusammen, "--outfile", gguf, "--outtype", "q8_0"],
                           capture_output=True, text=True, encoding="utf-8", errors="replace")
        if r.returncode != 0 or not os.path.exists(gguf):
            raise RuntimeError("convert_hf_to_gguf.py: " + (r.stderr or r.stdout).strip()[-600:])
        import shutil
        shutil.rmtree(zusammen, ignore_errors=True)  # 16-Bit-Zwischenstand (bis 28 GB) wieder freigeben
        melde(datei=gguf, art="modell")
    melde(phase="fertig", text="Training fertig.")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # Fehler als Meldung, damit AIRIS ihn verständlich anzeigen kann
        melde(fehler=f"{type(e).__name__}: {e}"[:1500])
        sys.exit(1)
