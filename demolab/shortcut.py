"""Ярлыки Demo Lab на рабочем столе и в меню «Пуск». Зовёт start.bat, можно и руками: python demolab/shortcut.py
В ярлык пишем тот же ID, что и у окна (APP_ID): так панель задач понимает, что это одна программа, и её можно закрепить."""
import ctypes
import os
import subprocess
import uuid
from ctypes import wintypes
from pathlib import Path

APP_ID = "DemoLab"
ROOT = Path(__file__).resolve().parent.parent
MAKE = """$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; $d=$env:DL
foreach ($p in 'Desktop','Programs') {
  $f=[Environment]::GetFolderPath($p)+'\\Demo Lab.lnk'
  $s=(New-Object -ComObject WScript.Shell).CreateShortcut($f)
  $s.TargetPath=$d+'\\venv\\Scripts\\pythonw.exe'; $s.Arguments='app.py'; $s.WorkingDirectory=$d; $s.IconLocation=$d+'\\web\\icon.ico'; $s.Save(); $f
}"""


class Key(ctypes.Structure):
    _fields_ = [("group", ctypes.c_byte * 16), ("id", wintypes.DWORD)]


class Value(ctypes.Structure):                               # PROPVARIANT со строкой
    _fields_ = [("kind", ctypes.c_ushort), ("pad", ctypes.c_ushort * 3), ("text", ctypes.c_wchar_p), ("rest", ctypes.c_void_p)]


def guid(s):
    return (ctypes.c_byte * 16).from_buffer_copy(uuid.UUID(s).bytes_le)


def set_id(path):
    """Записать APP_ID в готовый ярлык. Обычный WScript.Shell этого не умеет, поэтому через системный IPropertyStore."""
    store = ctypes.c_void_p()
    ctypes.OleDLL("shell32").SHGetPropertyStoreFromParsingName(
        ctypes.c_wchar_p(str(path)), None, 2, ctypes.byref(guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99")), ctypes.byref(store))      # 2 = на запись
    table = ctypes.cast(ctypes.cast(store, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
    key = Key(guid("9f4c2855-9f79-4b39-a8d0-e1d42de1d5f3"), 5)                    # System.AppUserModel.ID
    value = Value(kind=31, text=APP_ID)
    try:
        ctypes.WINFUNCTYPE(ctypes.HRESULT, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p)(table[6])(store, ctypes.addressof(key), ctypes.addressof(value))
        ctypes.WINFUNCTYPE(ctypes.HRESULT, ctypes.c_void_p)(table[7])(store)      # сохранить
    finally:
        ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)(table[2])(store)      # отпустить


def main():
    made = subprocess.run(["powershell", "-NoProfile", "-Command", MAKE], env={**os.environ, "DL": str(ROOT)}, check=True, capture_output=True, encoding="utf-8").stdout
    ctypes.OleDLL("ole32").CoInitialize(None)
    for f in made.splitlines():
        set_id(f)
    ctypes.windll.shell32.SHChangeNotify(0x08000000, 0, None, None)               # пусть Windows перечитает значки


if __name__ == "__main__":
    main()
