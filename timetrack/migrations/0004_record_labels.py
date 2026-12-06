from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('common', '0001_initial'),
        ('timetrack', '0003_concepts_trees'),
    ]

    operations = [
        migrations.AddField(
            model_name='record',
            name='labels',
            field=models.ManyToManyField(
                blank=True,
                related_name='time_records',
                to='common.label',
                verbose_name='etiquetas',
            ),
        ),
    ]
